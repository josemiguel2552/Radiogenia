/** Pasa peticiones ya preparadas ({ n, juego, messages }) por un servidor de chat. Uso: node … <casos.json> <juego> <parte/partes> <salida.jsonl> */
import fs from "node:fs";
const [ent, juego, parte, sal] = process.argv.slice(2), [k, m] = parte.split("/").map(Number);
const casos = JSON.parse(fs.readFileSync(ent, "utf8")).filter((x) => x.juego === juego).filter((_, i) => i % m === k);
for (const { n, messages } of casos) {
  const t0 = Date.now();
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`${process.env.URL_MODELO}/v1/chat/completions`, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.CLAVE_API || "x"}` }, signal: AbortSignal.timeout(290_000 * (i + 1)),
        body: JSON.stringify({ messages, temperature: 0, max_tokens: 400, chat_template_kwargs: { enable_thinking: false } }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      fs.appendFileSync(sal, JSON.stringify({ n, respuesta: String(d.choices[0].message.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim(), segundos: (Date.now() - t0) / 1000 }) + "\n");
      break;
    } catch (e) { if (i >= 2) throw e; console.log(`caso ${n}: reintento (${e.message})`); }
  }
}
console.log("respuestas:", casos.length);
