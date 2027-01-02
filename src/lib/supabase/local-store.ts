/**
 * A Supabase stand-in backed by a JSON file, for local mode.
 *
 * It implements the slice of the client the product actually uses — the
 * chain `from(table).select().eq().order().limit().maybeSingle()`, plus
 * insert, upsert, update and delete — and nothing else. A faithful clone of
 * PostgREST would be a project of its own; this is deliberately the subset
 * the report flow needs, and anything outside it fails loudly rather than
 * returning a plausible empty result that would look like missing data.
 *
 * Rows live in one file so a local install is a single thing to back up,
 * copy to another machine, or delete.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "fs";
import { basename, dirname, join, resolve } from "path";
import { encrypt } from "../encryption";
import { LOCAL_USER, localStorePath } from "../local-mode";
import { DEFAULT_TEMPLATES } from "../templates";

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

export interface Result<T> { data: T; error: { message: string } | null; count?: number | null }

/* ── The file ────────────────────────────────────────────────────────── */

// En globalThis y no en el módulo: Next puede cargar este fichero más de una
// vez en el mismo proceso, y dos memorias distintas se pisan al guardar —
// una copia vieja devolvería al disco los informes recién borrados.
const mem = ((globalThis as { __rgAlmacen?: { cache: Tables | null; path: string } }).__rgAlmacen ??= { cache: null, path: "" });

function load(): Tables {
  const path = resolve(localStorePath());
  if (mem.cache && mem.path === path) return mem.cache;
  mem.path = path;
  try {
    mem.cache = existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Tables) : {};
  } catch {
    // A corrupt store must not stop the app from opening: the radiologist
    // would have no way to recover. Start empty and keep the broken file.
    try { renameSync(path, `${path}.broken-${Date.now()}`); } catch { /* ignore */ }
    mem.cache = {};
  }
  seed(mem.cache);
  return mem.cache;
}

/**
 * The rows a fresh machine needs to be usable.
 *
 * Without these the app boots into gates that make no sense on one
 * computer: an approval queue with nobody to approve, a subscription wall
 * with no Stripe behind it, and an AI config pointing at a provider that
 * was never set up. Each is correct on the hosted product and meaningless
 * here, so local mode answers them once and never asks again.
 */
function seed(t: Tables) {
  let dirty = false;

  if (!t.profiles?.length) {
    t.profiles = [{
      id: LOCAL_USER.id,
      email: LOCAL_USER.email,
      role: "radiologist",
      approved: true,          // nobody to approve you on your own machine
      email_verified: true,    // no mail server to verify against
      // "unlimited" and not an invented name: the quota code looks the
      // plan up in PLANS and a name that is not there crashes the report
      // routes. On your own machine there is nothing to meter anyway.
      subscription_plan: "unlimited",
      org_id: null,
      created_at: new Date().toISOString(),
    }];
    dirty = true;
  }

  if (!t.global_model_config?.length) {
    t.global_model_config = [{
      id: "local",
      provider: "custom",
      model_name: process.env.RADIOGENAI_LOCAL_MODEL || "qwen3:4b",
      custom_base_url: process.env.OLLAMA_URL || "http://localhost:11434",
      // The call is to a model on this machine, which checks nothing. The
      // field is encrypted anyway so the normal code path is untouched —
      // local mode must not need its own branch inside every route.
      api_key_encrypted: encrypt("local"),
      created_at: new Date().toISOString(),
    }];
    dirty = true;
  }

  // El puerto del motor cambia en cada arranque, así que la fila
  // guardada envejece mal: apunta al puerto de la primera sesión. El
  // valor bueno es el del entorno, y aquí se refresca para que el
  // fichero no contradiga a la realidad.
  const motorAhora = process.env.OLLAMA_URL;
  const config = t.global_model_config?.[0];
  if (motorAhora && config && config.custom_base_url !== motorAhora) {
    config.custom_base_url = motorAhora;
    dirty = true;
  }

  if (!t.global_templates?.length) {
    // The report catalogue. On the hosted product these rows are seeded
    // into Supabase once from the same constant; here there is no seed
    // step to run and no administrator to run it, and without them the
    // panel opens to "no hay plantillas disponibles" — a product with
    // nothing to do. Same shape as /api/seed writes, so the routes that
    // read them need no local branch.
    t.global_templates = DEFAULT_TEMPLATES.map((tpl) => ({
      id: `global-${tpl.id}`,
      name: tpl.title,
      modality: tpl.technique,
      base_template_id: tpl.id,
      structure: tpl,
      is_active: true,
      created_at: new Date().toISOString(),
    }));
    dirty = true;
  }

  if (dirty) { mem.cache = t; save(); }
}

function save() {
  if (!mem.cache) return;
  const path = mem.path || resolve(localStorePath());
  mkdirSync(dirname(path), { recursive: true });
  // Written to a sibling and renamed: a crash mid-write would otherwise
  // leave a half-file, and this store is the user's only copy.
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(mem.cache, null, 2), "utf8");
  renameSync(tmp, path);
}

/** Empties the in-memory cache. For tests. */
export function _resetLocalStore() {
  mem.cache = null;
  mem.path = "";
}

/* ── Los informes guardados ──────────────────────────────────────────── */

/** Toda tabla en la que acaba algún texto dictado o redactado. */
const CON_TEXTO_CLINICO = ["reports", "report_metrics", "audit_logs", "style_samples", "style_patterns"];

export function contarInformesLocales(): number {
  return load().reports?.length ?? 0;
}

/**
 * Borra los informes y todo lo que los cita: métricas, registro y las frases
 * aprendidas de ellos. Quedan plantillas, frases de normalidad y ajustes.
 * También las copias apartadas de un almacén dañado, que los llevan dentro.
 */
export function borrarInformesLocales(): number {
  const t = load();
  const n = t.reports?.length ?? 0;
  for (const tabla of CON_TEXTO_CLINICO) if (t[tabla]) t[tabla] = [];
  save();
  const carpeta = dirname(mem.path);
  for (const f of readdirSync(carpeta)) {
    if (f.startsWith(`${basename(mem.path)}.broken-`)) rmSync(join(carpeta, f), { force: true });
  }
  return n;
}

/* ── The query chain ─────────────────────────────────────────────────── */

type Op = "eq" | "neq" | "in" | "gt" | "gte" | "lt" | "lte" | "is" | "not";
interface Filter { column: string; value: unknown; op: Op }

/** Un solo sitio para todos los filtros: leer, modificar y borrar comparan igual. */
function cumple(r: Row, f: Filter): boolean {
  const v = r[f.column];
  switch (f.op) {
    case "eq": return v === f.value;
    case "neq": return v !== f.value;
    case "in": return Array.isArray(f.value) && (f.value as unknown[]).includes(v);
    case "is": return (v ?? null) === f.value;
    case "not": return (v ?? null) !== f.value;
    default: {
      // Como en SQL, un valor ausente no cumple ninguna comparación.
      if (v === null || v === undefined) return false;
      const a = v as never, b = f.value as never;
      return f.op === "gt" ? a > b : f.op === "gte" ? a >= b : f.op === "lt" ? a < b : a <= b;
    }
  }
}

class Query implements PromiseLike<Result<Row[]>> {
  private filters: Filter[] = [];
  private sort: { column: string; asc: boolean } | null = null;
  private max: number | null = null;

  constructor(private table: string, private opts?: { count?: string; head?: boolean }) {}

  private filtradas(): Row[] {
    return (load()[this.table] ?? []).filter((r) => this.filters.every((f) => cumple(r, f)));
  }

  private rows(): Row[] {
    let out = this.filtradas();
    if (this.sort) {
      const { column, asc } = this.sort;
      out = [...out].sort((a, b) => {
        const x = a[column] as never;
        const y = b[column] as never;
        if (x === y) return 0;
        return (x > y ? 1 : -1) * (asc ? 1 : -1);
      });
    }
    if (this.max !== null) out = out.slice(0, this.max);
    return out;
  }

  select(): this { return this; }
  eq(column: string, value: unknown): this { this.filters.push({ column, value, op: "eq" }); return this; }
  neq(column: string, value: unknown): this { this.filters.push({ column, value, op: "neq" }); return this; }
  in(column: string, value: unknown[]): this { this.filters.push({ column, value, op: "in" }); return this; }
  gt(column: string, value: unknown): this { this.filters.push({ column, value, op: "gt" }); return this; }
  gte(column: string, value: unknown): this { this.filters.push({ column, value, op: "gte" }); return this; }
  lt(column: string, value: unknown): this { this.filters.push({ column, value, op: "lt" }); return this; }
  lte(column: string, value: unknown): this { this.filters.push({ column, value, op: "lte" }); return this; }
  is(column: string, value: unknown): this { this.filters.push({ column, value, op: "is" }); return this; }
  order(column: string, opts?: { ascending?: boolean }): this {
    this.sort = { column, asc: opts?.ascending !== false };
    return this;
  }
  limit(n: number): this { this.max = n; return this; }

  async maybeSingle(): Promise<Result<Row | null>> {
    return { data: this.rows()[0] ?? null, error: null };
  }

  /** Mirrors PostgREST: no row is an error, not a null. */
  async single(): Promise<Result<Row | null>> {
    const row = this.rows()[0];
    return row
      ? { data: row, error: null }
      : { data: null, error: { message: "No rows found" } };
  }

  then<R1 = Result<Row[]>, R2 = never>(
    onfulfilled?: ((v: Result<Row[]>) => R1 | PromiseLike<R1>) | null,
    onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    return Promise.resolve({
      data: this.opts?.head ? [] : this.rows(),
      error: null,
      ...(this.opts?.count ? { count: this.filtradas().length } : {}),
    } as Result<Row[]>).then(onfulfilled, onrejected);
  }
}

/** A write that can still be `.select().single()`-ed, as the routes do. */
class Write implements PromiseLike<Result<Row[]>> {
  constructor(private rows: Row[]) {}
  select(): this { return this; }
  async single(): Promise<Result<Row | null>> { return { data: this.rows[0] ?? null, error: null }; }
  async maybeSingle(): Promise<Result<Row | null>> { return { data: this.rows[0] ?? null, error: null }; }
  eq(): this { return this; }
  then<R1 = Result<Row[]>, R2 = never>(
    onfulfilled?: ((v: Result<Row[]>) => R1 | PromiseLike<R1>) | null,
    onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    return Promise.resolve({ data: this.rows, error: null } as Result<Row[]>)
      .then(onfulfilled, onrejected);
  }
}

class Table {
  constructor(private name: string) {}

  select(_columns?: string, opts?: { count?: string; head?: boolean }): Query { return new Query(this.name, opts); }

  insert(rows: Row | Row[]): Write {
    const list = Array.isArray(rows) ? rows : [rows];
    const store = load();
    const table = (store[this.name] ??= []);
    const added = list.map((r) => ({ id: cryptoId(), created_at: new Date().toISOString(), ...r }));
    table.push(...added);
    save();
    return new Write(added);
  }

  /**
   * `onConflict` puede nombrar varias columnas ("user_id,modality,section_label")
   * y cuentan TODAS: con solo la primera, cada frase de normalidad guardada
   * borraba la anterior, porque en este equipo el usuario es siempre el mismo.
   */
  upsert(rows: Row | Row[], opts?: { onConflict?: string; ignoreDuplicates?: boolean }): Write {
    const list = Array.isArray(rows) ? rows : [rows];
    const keys = (opts?.onConflict || "id").split(",").map((k) => k.trim()).filter(Boolean);
    const store = load();
    const table = (store[this.name] ??= []);
    const out: Row[] = [];
    for (const r of list) {
      const i = table.findIndex((x) => keys.every((k) => x[k] !== undefined && x[k] === r[k]));
      if (i >= 0) {
        if (opts?.ignoreDuplicates) continue;
        table[i] = { ...table[i], ...r };
        out.push(table[i]);
      } else {
        const added = { id: cryptoId(), created_at: new Date().toISOString(), ...r };
        table.push(added);
        out.push(added);
      }
    }
    save();
    return new Write(out);
  }

  update(patch: Row): UpdateDelete { return new UpdateDelete(this.name, "update", patch); }
  delete(): UpdateDelete { return new UpdateDelete(this.name, "delete"); }
}

class UpdateDelete implements PromiseLike<Result<Row[]>> {
  private filters: Filter[] = [];
  constructor(private table: string, private kind: "update" | "delete", private patch?: Row) {}
  eq(column: string, value: unknown): this { this.filters.push({ column, value, op: "eq" }); return this; }
  neq(column: string, value: unknown): this { this.filters.push({ column, value, op: "neq" }); return this; }
  in(column: string, value: unknown[]): this { this.filters.push({ column, value, op: "in" }); return this; }
  select(): this { return this; }
  async single(): Promise<Result<Row | null>> { const r = this.run(); return { data: r[0] ?? null, error: null }; }
  async maybeSingle(): Promise<Result<Row | null>> { const r = this.run(); return { data: r[0] ?? null, error: null }; }

  private run(): Row[] {
    const store = load();
    const table = (store[this.table] ??= []);
    const hit = (r: Row) => this.filters.every((f) => cumple(r, f));
    const touched: Row[] = [];
    if (this.kind === "delete") {
      store[this.table] = table.filter((r) => { if (hit(r)) { touched.push(r); return false; } return true; });
    } else {
      for (const r of table) if (hit(r)) { Object.assign(r, this.patch); touched.push(r); }
    }
    save();
    return touched;
  }

  then<R1 = Result<Row[]>, R2 = never>(
    onfulfilled?: ((v: Result<Row[]>) => R1 | PromiseLike<R1>) | null,
    onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    return Promise.resolve({ data: this.run(), error: null } as Result<Row[]>)
      .then(onfulfilled, onrejected);
  }
}

function cryptoId(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/* ── The client ──────────────────────────────────────────────────────── */

/**
 * Enough of the Supabase client for local mode.
 *
 * `auth.getUser` always returns the one local user: on a single machine
 * with no server there is nobody else to be, and the 63 routes that ask
 * who is calling all get the same honest answer.
 */
export function createLocalClient() {
  return {
    auth: {
      async getUser() { return { data: { user: { ...LOCAL_USER } }, error: null }; },
      async getSession() {
        return { data: { session: { user: { ...LOCAL_USER } } }, error: null };
      },
      async signOut() { return { error: null }; },
    },
    from(table: string) { return new Table(table); },
  };
}
