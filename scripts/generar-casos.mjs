/** Pasa peticiones ya preparadas ({ n, juego, messages }) por un servidor de chat. Uso: node … <casos.json> <juego> <parte/partes> <salida.jsonl> */
import fs from "node:fs";
import http from "node:http";
import https from "node:https";

// http y no fetch: fetch corta a los 5 minutos sin respuesta, y el modelo
// grande en CPU tarda más.
const pedir = (cuerpo) => new Promise((si, no) => {
  const u = new URL(`${process.env.URL_MODELO}/v1/chat/completions`);
  const req = (u.protocol === "https:" ? https : http).request(u, { method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(cuerpo), Authorization: `Bearer ${process.env.CLAVE_API || "x"}` } }, (res) => {
    let t = ""; res.setEncoding("utf8"); res.on("data", (c) => (t += c));
    res.on("end", () => (res.statusCode < 400 ? si(JSON.parse(t)) : no(new Error(`HTTP ${res.statusCode}`))));
  });
  req.on("error", no); req.end(cuerpo);
});

const [ent, juego, parte, sal] = process.argv.slice(2), [k, m] = parte.split("/").map(Number);
const casos = JSON.parse(fs.readFileSync(ent, "utf8")).filter((x) => x.juego === juego).filter((_, i) => i % m === k);
for (const { n, messages } of casos) {
  const t0 = Date.now();
  for (let i = 0; ; i++) {
    try {
      const d = await pedir(JSON.stringify({ messages, temperature: 0, max_tokens: 400, chat_template_kwargs: { enable_thinking: false } }));
      fs.appendFileSync(sal, JSON.stringify({ n, respuesta: String(d.choices[0].message.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim(), segundos: (Date.now() - t0) / 1000 }) + "\n");
      break;
    } catch (e) { if (i >= 2) throw e; console.log(`caso ${n}: reintento (${e.message})`); }
  }
}
console.log("respuestas:", casos.length);
