/**
 * THIRD_PARTY_NOTICES.txt para el instalador: licencias y copyrights de
 * todo lo que se redistribuye (MIT, Apache, LGPL… lo exigen). Va como
 * archivo en la carpeta de instalación, no en la interfaz.
 */
import { readdirSync, readFileSync, existsSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";

const COMPONENTES = `Radiogenia incluye o descarga los siguientes componentes de terceros.

== Modelos (se descargan en el primer arranque) ==

Qwen3.5-9B — Copyright (c) Alibaba Cloud (Qwen team). Apache License 2.0.
  https://www.apache.org/licenses/LICENSE-2.0
  Modificado: cuantizado a GGUF Q4_K_M y adaptado (LoRA) por Radiogenia.
Whisper large-v3-turbo (cuantizado q5_0, ggml) — Copyright (c) 2022 OpenAI. MIT License.

== Motores ==

llama.cpp / ggml — Copyright (c) 2023-2024 The ggml authors. MIT License.
whisper.cpp — Copyright (c) 2023-2024 The ggml authors. MIT License.

== NVIDIA CUDA runtime (cudart, cuBLAS) ==

Copyright (c) NVIDIA Corporation. Redistribuido junto a la aplicación según
el NVIDIA CUDA Toolkit End User License Agreement, Attachment A.
  https://docs.nvidia.com/cuda/eula/

== Electron ==

Copyright (c) Electron contributors / GitHub Inc. MIT License. Incluye
Chromium (licencias en LICENSES.chromium.html) y Node.js (MIT).

MIT License (texto aplicable a los componentes MIT anteriores):
Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions: The above copyright
notice and this permission notice shall be included in all copies or
substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS",
WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.
`;

function paquetes(dir, out = new Map()) {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    if (n.startsWith(".")) continue;
    const p = join(dir, n);
    if (n.startsWith("@")) { paquetes(p, out); continue; }
    const pj = join(p, "package.json");
    if (!existsSync(pj)) continue;
    try {
      const j = JSON.parse(readFileSync(pj, "utf8"));
      const id = `${j.name}@${j.version}`;
      if (!out.has(id)) {
        // El empaquetado de Next deja fuera los LICENSE: se buscan también
        // en el node_modules del proyecto.
        let texto = "";
        for (const d of [p, join(process.cwd(), "node_modules", j.name)]) {
          if (!existsSync(d)) continue;
          const f = readdirSync(d).find((x) => /^(licen[cs]e|copying|notice)(\.|-|$)/i.test(x) && statSync(join(d, x)).isFile());
          if (f) { texto = readFileSync(join(d, f), "utf8").trim(); break; }
        }
        out.set(id, { lic: typeof j.license === "string" ? j.license : j.license?.type || "ver repositorio", texto });
      }
      paquetes(join(p, "node_modules"), out);
    } catch { /* paquete roto: se ignora */ }
  }
  return out;
}

export function escribirAvisos(nodeModules, destino) {
  const lista = [...paquetes(nodeModules)].sort(([a], [b]) => a.localeCompare(b));
  const partes = [COMPONENTES, "\n== Paquetes JavaScript incluidos ==\n"];
  for (const [id, { lic, texto }] of lista) partes.push(`\n---- ${id} (${lic}) ----\n${texto}\n`);
  writeFileSync(destino, partes.join(""));
  return lista.length;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = escribirAvisos(process.argv[2], process.argv[3]);
  console.log(`${n} paquetes en ${process.argv[3]}`);
}
