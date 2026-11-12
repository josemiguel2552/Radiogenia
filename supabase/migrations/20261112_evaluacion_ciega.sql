-- Evaluación ciega de conclusiones por radiólogos (estudio de validación).
--
-- Los evaluadores no tienen cuenta: entran con un enlace secreto. Solo se
-- guarda el HASH del token. Todo el acceso pasa por la API con el cliente
-- de servicio; RLS activado y sin políticas = nadie más puede leer nada.
--
-- La clave (qué versión es cada conclusión) va en su propia tabla y la API
-- de los evaluadores nunca la toca.

create table if not exists evaluacion_estudios (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  creado timestamptz not null default now()
);

create table if not exists evaluacion_casos (
  estudio_id uuid not null references evaluacion_estudios(id) on delete cascade,
  caso_id text not null,
  hallazgos jsonb not null,           -- ["frase", …] (anonimizado)
  conclusiones jsonb not null,        -- [{ "codigo": "A", "texto": "…" }, …] en orden aleatorio
  primary key (estudio_id, caso_id)
);

create table if not exists evaluacion_clave (
  estudio_id uuid not null references evaluacion_estudios(id) on delete cascade,
  caso_id text not null,
  codigo text not null,
  version text not null,
  -- Varias versiones pueden compartir código: si producen el mismo texto, se
  -- muestra una sola vez y la valoración cuenta para todas.
  primary key (estudio_id, caso_id, codigo, version)
);

create table if not exists evaluacion_evaluadores (
  id uuid primary key default gen_random_uuid(),
  estudio_id uuid not null references evaluacion_estudios(id) on delete cascade,
  nombre text not null,
  token_hash text not null unique,
  casos text[] not null,              -- casos asignados, en el orden en que se le muestran
  empezado timestamptz,
  terminado timestamptz
);

create table if not exists evaluacion_respuestas (
  evaluador_id uuid not null references evaluacion_evaluadores(id) on delete cascade,
  caso_id text not null,
  codigo text not null,
  correccion smallint check (correccion between 1 and 5),
  exhaustividad smallint check (exhaustividad between 1 and 5),
  priorizacion smallint check (priorizacion between 1 and 5),
  agrupacion smallint check (agrupacion between 1 and 5),
  global smallint check (global between 1 and 5),
  firmaria boolean,
  comentario text,
  actualizado timestamptz not null default now(),
  primary key (evaluador_id, caso_id, codigo)
);

alter table evaluacion_estudios enable row level security;
alter table evaluacion_casos enable row level security;
alter table evaluacion_clave enable row level security;
alter table evaluacion_evaluadores enable row level security;
alter table evaluacion_respuestas enable row level security;
