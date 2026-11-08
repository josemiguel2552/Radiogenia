#!/usr/bin/env node
/**
 * Genera el par de claves de licencia. Se ejecuta UNA vez.
 *
 *   node scripts/make-license-keys.mjs
 *
 * La mitad privada firma licencias y vive solo en el servidor de
 * radiogen.ai. La mitad pública se compila dentro de la aplicación
 * descargable, que así puede comprobar una licencia pero no crearla.
 *
 * Es asimétrica justamente por eso: un secreto compartido dentro de un
 * binario que se instala en el ordenador del cliente es un secreto que
 * tiene todo el mundo, y el primero que lo encuentre fabrica licencias.
 *
 * El script escribe los ficheros y dice exactamente dónde va cada uno.
 * No los sube a ningún sitio ni los imprime enteros por pantalla: una
 * clave privada en el historial de la terminal es una clave filtrada.
 */

import { existsSync, writeFileSync } from "fs";
import { generateKeyPairSync } from "crypto";
import { resolve } from "path";

const PRIV = resolve("license.key");
const PUB = resolve("license.pub");

// Sobrescribir un par existente deja sin validez todas las licencias ya
// emitidas, y los clientes que las tengan instaladas dejarían de poder
// abrir la aplicación. Nunca en silencio.
for (const f of [PRIV, PUB]) {
  if (existsSync(f)) {
    console.error(
      `\n  Ya existe ${f}.\n\n` +
      "  Si generas un par nuevo, TODAS las licencias ya emitidas dejan de\n" +
      "  valer y quien las tenga instaladas no podrá abrir la aplicación.\n" +
      "  Borra los ficheros a mano si de verdad quieres reemplazarlas.\n",
    );
    process.exit(1);
  }
}

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pub = publicKey.export({ type: "spki", format: "pem" }).toString();
const priv = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

writeFileSync(PRIV, priv, { encoding: "utf8", mode: 0o600 });
writeFileSync(PUB, pub, "utf8");

console.log(`
  Par de claves creado.

  1) LA PRIVADA → variable de entorno en Vercel
     Nombre:  LICENSE_PRIVATE_KEY
     Valor:   el contenido completo de ${PRIV}
              (las cinco líneas, incluidas BEGIN y END)
     Dónde:   Vercel → el proyecto → Settings → Environment Variables

  2) LA PÚBLICA → secret del repositorio en GitHub
     Nombre:  LICENSE_PUBLIC_KEY
     Valor:   el contenido completo de ${PUB}
     Dónde:   GitHub → Settings → Secrets and variables → Actions

  Después:
   · Vuelve a desplegar en Vercel, o la variable no estará en marcha.
   · Vuelve a lanzar los instaladores, o llevarán dentro la clave vieja
     (o ninguna) y dirán que la instalación está incompleta.

  Y BORRA ${PRIV} del ordenador cuando esté en Vercel. No lo subas al
  repositorio: está en .gitignore, pero un copia y pega se salta eso.
`);
