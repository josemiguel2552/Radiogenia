# Versión local: lo que falta

Todo lo que se podía hacer sin ti está hecho. Quedan **tres pasos**, en
este orden, porque cada uno depende del anterior. Una hora larga en
total, y la mayor parte es esperar a que se descarguen 4 GB.

Al final de cada paso hay cómo comprobar que salió bien, para que no
descubras un fallo tres pasos más tarde.

---

## 1 · Las claves de licencia · 5 minutos

```bash
node scripts/make-license-keys.mjs
```

Crea `license.key` y `license.pub` y te dice dónde va cada uno. En
resumen:

| Fichero | Dónde | Nombre |
|---|---|---|
| `license.key` | Vercel → Settings → Environment Variables | `LICENSE_PRIVATE_KEY` |
| `license.pub` | GitHub → Settings → Secrets → Actions | `LICENSE_PUBLIC_KEY` |

La privada firma, la pública comprueba. Por eso la pública puede viajar
dentro de una aplicación que se instala en el ordenador de un cliente y
la privada no sale nunca de Vercel: así la copia instalada puede
verificar una licencia pero no fabricarla.

Después: **vuelve a desplegar en Vercel**, o la variable no estará en
marcha. Y borra `license.key` de tu ordenador cuando ya esté en Vercel.

> Si generas un par nuevo más adelante, todas las licencias ya emitidas
> dejan de valer. El script se niega a sobrescribir por eso.

**Comprobación:** entra en el panel de admin → Plataforma → Versión
local → *Emitir licencia*. Si sale un texto largo en base64, hecho. Si
dice que falta `LICENSE_PRIVATE_KEY`, el despliegue todavía no ha
recogido la variable.

---

## 2 · Los modelos · 1 hora, casi toda esperando

```bash
node scripts/prepare-models.mjs
```

Descarga los dos, los renombra a los nombres que busca la aplicación y
escribe un `models.json` con sus sha256. Deja una carpeta `models/` con
tres ficheros.

| | Qué es | Tamaño |
|---|---|---|
| `radiogenia-report.gguf` | Qwen3 4B Instruct Q4_K_M | ~2,5 GB |
| `radiogenia-voice.bin` | Whisper large-v3-turbo (ggml) | ~1,6 GB |
| `models.json` | Los sha256 de los dos | 300 bytes |

Súbelos a **`https://radiogen.ai/models/`** conservando los nombres. Dos
condiciones para el sitio que los sirva:

- **Tiene que aceptar peticiones Range.** Es lo que permite reanudar una
  descarga de gigabytes que se corta a la mitad. Sin eso, un fallo al
  90 % empieza de cero y la gente abandona.
- **Sin autenticación.** La aplicación los pide recién instalada, cuando
  todavía no hay sesión de nada.

> No he podido comprobar las URLs de descarga: el contenedor donde
> trabajo no llega a huggingface.co. Si alguna da 404 es que el fichero
> se movió de sitio; bájalo a mano del repositorio oficial y pásale la
> ruta: `node scripts/prepare-models.mjs --voice ~/Descargas/ggml-xxx.bin`.

**Comprobación:**

```bash
curl -r 0-99 -o /dev/null -w '%{http_code}\n' \
  https://radiogen.ai/models/radiogenia-voice.bin
```

Tiene que responder **206**. Si responde 200, el servidor ignora Range y
las descargas no se podrán reanudar.

---

## 3 · Los instaladores · 15 minutos de espera

Los tres se construyen ya en CI, verificado en una ejecución en verde:

| | |
|---|---|
| `Radiogenia-0.1.0-windows.exe` | 294 MB · **con** los servidores de modelo dentro |
| `Radiogenia-0.1.0-mac-{arm64,x64}.dmg` | 559 MB · sin ellos, ver abajo |
| `Radiogenia-0.1.0-linux.AppImage` | 345 MB · sin ellos, ver abajo |

Pero están hechos **sin la clave pública dentro**, porque se
construyeron antes del paso 1, así que dirían que la instalación está
incompleta. Hay que rehacerlos:

> **GitHub → Actions → CI → Run workflow → main**

El trabajo *Instaladores* construye los tres y los deja como artefactos
de la ejecución. Para una publicación de verdad, con los ficheros
colgados de una release:

```bash
git tag -a v1.0.0 -m "Primera versión local"
git push origin v1.0.0
```

Eso crea una **release en borrador** con los tres instaladores dentro.
Nadie la ve hasta que la publiques tú.

**Comprobación:** descarga el instalador de tu sistema, instálalo y
ábrelo. Tiene que pedirte la licencia (no quedarse en blanco). Pega la
que emitiste en el paso 1, y debería descargar los modelos del paso 2 y
abrir el panel.

---

### Los servidores de modelo en macOS y Linux

Windows ya los lleva dentro (llama-server, whisper-server y sus DLL: son
los 57 MB que separan los 237 MB de antes de los 294 de ahora). En macOS
y Linux ninguno de los patrones de nombre casó con los assets que
publican hoy llama.cpp y whisper.cpp.

**No bloquea la prueba**: el instalador abre, se activa y descarga los
modelos. Lo que no puede todavía, en esos dos sistemas, es redactar ni
dictar, porque falta el binario que carga el modelo.

Arreglarlo es mirar un log y cambiar una línea. En
**Actions → la última ejecución → Instaladores (macOS)** o **(Linux) →
paso "Fetch the model servers"** aparecen impresos los nombres reales de
los assets de las tres publicaciones más recientes. Con esos nombres se
corrigen los patrones de `.github/workflows/desktop-release.yml`:

```yaml
mac)   llama_try="*macos-arm64.zip ..."
linux) llama_try="*ubuntu-x64.zip ..."
```

No pude averiguarlos desde aquí: este contenedor tiene acceso de lectura
git a esos repositorios pero no a la API de GitHub, que es donde viven
los nombres de los assets.

## Lo que NO hace falta para que funcione

**Firmar el código.** Sin certificado, Windows y macOS enseñan un aviso
de "aplicación no verificada" al instalar. Funciona igual, pero para un
producto médico de pago ese aviso cuesta ventas. Apple son 99 $/año y un
certificado OV de Windows unos 300-400 €/año. Se puede hacer más
adelante sin tocar nada del código: el workflow ya tiene dónde ponerlo.

---

## Cuando quieras ponerlo a la venta

Ahora mismo la versión local **no se ofrece en ningún sitio** de la
plataforma y solo un administrador puede emitir licencias. Para abrirlo:

En `src/app/api/local/license/route.ts`, sustituye el bloque de
`requireAdmin()` por la comprobación de suscripción que está escrita
justo debajo — plan de pago o pertenencia a una institución. Son cinco
líneas y ya están ahí, comentadas con lo que hacen.

Falta además la página de descarga para el cliente: un sitio donde vea
su licencia y el enlace al instalador. La API ya existe
(`GET /api/local/license`), solo falta la pantalla.

---

## Lo que sigue pendiente de antes, sin relación con esto

- Pegar las migraciones de Supabase (`20260929`, `20261014`, `20261015`,
  `20261030`, `20261031_finetune_jobs`, `20261102_conclusion_style_detallada`,
  `20261104_game_scores`).
- **Rotar las claves de DeepSeek y Together.**
