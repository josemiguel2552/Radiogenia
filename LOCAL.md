# Radiogenia en tu ordenador, sin internet

Tu informe no sale de la máquina: no hay Supabase, no hay cuenta y no hay
red. Los datos viven en un fichero JSON junto a la app.

## Qué necesitas una vez

**1. Ollama** — el motor que ejecuta el modelo. <https://ollama.com>

**2. Un modelo** (~2,5 GB, una sola descarga):

```bash
ollama pull qwen3:4b
```

**3. whisper.cpp**, si quieres dictar. Su servidor habla el MISMO endpoint
`/v1/audio/transcriptions` al que la aplicación ya enviaba el audio, así
que el dictado local es un cambio de dirección, no una integración nueva:

```bash
whisper-server -m ggml-large-v3-turbo.bin --port 8178 -l auto
```

## Arrancar

```bash
node scripts/local.mjs
```

Comprueba que todo esté en su sitio, compila la primera vez (un par de
minutos) y abre el navegador. Para parar, Ctrl-C.

| Variable | Para qué | Por defecto |
|---|---|---|
| `RADIOGENAI_LOCAL_MODEL` | Otro modelo | `qwen3:4b` |
| `OLLAMA_URL` | Ollama en otro sitio | `http://localhost:11434` |
| `RADIOGENAI_LOCAL_STORE` | Dónde guardar tus datos | `.radiogenai-local.json` |
| `RADIOGENAI_LOCAL_WHISPER_URL` | whisper.cpp en otro sitio | `http://localhost:8178` |
| `PORT` | Otro puerto | `3000` |

## Qué funciona y qué no

| | |
|---|---|
| ✅ Redacción de hallazgos y conclusión | Contra el modelo de tu máquina |
| ✅ Plantillas, incluidas las tuyas | Guardadas en el fichero local |
| ✅ Chuletas, calculadoras, el juego | Nunca necesitaron red |
| ✅ **Dictado por voz** | Contra whisper.cpp en tu máquina. El vocabulario radiológico, el idioma y el contexto previo viajan igual que en la nube. |
| ❌ Panel de admin, hospitales, facturación | No tienen sentido en una sola máquina |

## Cuánto tarda

Depende de tu procesador. Con 8 núcleos y un modelo de 4B, la conclusión
ronda los 10-15 s y el texto va apareciendo mientras se genera. Para medir
tu máquina de verdad:

```bash
ollama run qwen3:4b --verbose "Resume en una frase: paciente con dolor abdominal."
```

Si va lento, prueba un modelo más pequeño (`qwen3:1.7b`). Si va sobrado y
tienes 16 GB o más, `qwen3:8b` escribe mejores conclusiones.

## Calidad de la conclusión

Un modelo local pequeño sigue peor las reglas del informe que el modelo de
la nube: puede diagnosticar donde no debe, o colar una recomendación.
Mídelo antes de fiarte, con tus propios casos:

```bash
npx tsx scripts/local-model-eval.ts --cases casos.json --models qwen3:4b,qwen3:8b
```

Te dice qué porcentaje de conclusiones sale sin romper ninguna regla,
puntuado con el detector que ya usa el producto.

## Sobre el interruptor

El modo local desactiva la autenticación, así que no es una variable que
se pueda encender en producción: cualquier señal de despliegue gestionado
(Vercel, Netlify, Lambda, Cloud Run) lo ignora por completo. Además es un
**build distinto** — Next.js fija la variable al compilar —, así que la
versión desplegada no es un build con el interruptor apagado, es un build
sin interruptor.


## La versión descargable

Lo anterior es el modo local arrancado a mano desde el repositorio. La
versión que se compra en radiogen.ai es la misma aplicación dentro de un
instalador: se descarga, se instala y se abre con un icono.

```bash
LICENSE_PUBLIC_KEY="$(cat license.pub)" npm run desktop:build
```

Produce un instalador para el sistema en el que se ejecuta —un `.exe` solo
se puede hacer en Windows y un `.dmg` solo en macOS—, por lo que los tres
los construye `.github/workflows/desktop-release.yml` en sus respectivos
runners al publicar una etiqueta `v*`.

Lo que hace el lanzador, y que es justo lo que decide si funciona en el
ordenador de otra persona:

- Los datos del radiólogo van al directorio de usuario del sistema, nunca
  junto al ejecutable: en Windows eso está bajo Archivos de programa y no
  se puede escribir.
- La clave de cifrado se genera una vez y se guarda. Si cambiara entre
  arranques, las plantillas guardadas quedarían ilegibles.
- Pide al sistema un puerto libre. El 3000 está ocupado a menudo en una
  estación de trabajo, y un puerto fijo significa que la app no abre y no
  dice por qué.
- Los dos modelos arrancan como procesos hijos y se paran al cerrar, para
  no dejar 3 GB de memoria ocupada.

### La licencia

La versión local se paga, y se comprueba **sin red**: es una firma Ed25519
y no un secreto compartido, porque el verificador se instala en el
ordenador del cliente. Una clave simétrica dentro de un binario es una
clave que tiene todo el mundo y el primero que la encuentre fabrica
licencias; con una firma, la copia instalada puede comprobar una licencia
pero no crearla.

- `LICENSE_PRIVATE_KEY` vive solo en radiogen.ai, que emite las licencias
  en `/api/local/license` a quien tenga suscripción activa.
- La mitad pública se compila dentro de la app descargable.
- La licencia se reemite cada vez en lugar de almacenarse: una suscripción
  cancelada simplemente deja de producir licencias nuevas y la que está en
  el ordenador caduca sola. No hay lista de revocación ni nada que una
  máquina sin red tenga que ir a consultar.

No pretende ser inviolable: quien quiera puede parchear un binario que es
suyo. El objetivo es que un cliente honesto pueda trabajar en un avión y
que la licencia no se pueda falsificar ni repartir por un hospital entero.

### El primer arranque

Los modelos (unos 5 GB) no caben en el instalador, así que se descargan
una vez después de instalar, al directorio de datos del usuario. La
pantalla de configuración muestra cuánto lleva cada uno.

Se puede cerrar la aplicación a media descarga: se reanuda desde el byte
que ya había llegado, con una petición Range. Esa es la parte que importa
en un hospital, donde la conexión se cae. Y el fichero se escribe como
`.part` y solo se renombra al terminar: un `.gguf` truncado con el nombre
definitivo arrancaría un servidor de modelo que falla de una forma
indistinguible de una instalación rota.

| Variable | Para qué | Por defecto |
|---|---|---|
| `RADIOGENAI_MODELS_URL` | De dónde se descargan | `https://radiogen.ai/models` |
| `RADIOGENAI_MODELS_DIR` | Dónde se guardan | datos de usuario `/models` |

Queda pendiente servir esos dos ficheros en `radiogen.ai/models`.


## Que no salga nada a la red, comprobado

Auditar el código buscando llamadas salientes no basta: el flujo de un
informe toca decenas de módulos y varios SDK hacen peticiones por su
cuenta sin anunciarlo. Así que en modo local el proceso sustituye `fetch`
al arrancar y rechaza cualquier destino que no sea esta máquina. Una
llamada añadida el mes que viene falla en desarrollo en vez de llamar a
casa desde el ordenador de un radiólogo.

La única excepción es la descarga de los modelos del primer arranque, por
host, desde la misma variable que la configura.

Lo que hubo que arreglar para que fuera verdad, encontrado mirando qué
pedía de verdad la ventana y no leyendo el código:

- Las tipografías de informe se cargaban por `@import` desde Google
  Fonts. Tailwind v4 descarta un import remoto, así que **no llegaban
  nunca**, ni siquiera en la web: cada "Poppins" o "Garamond" que elegía
  un usuario se dibujaba con la fuente del sistema. Ahora se descargan al
  compilar y las sirve la propia aplicación.
- El panel creaba un cliente de Supabase en el navegador para leer la
  configuración del modelo. Sin proyecto Supabase eso lanza una excepción
  y se llevaba el panel entero a su pantalla de error. Ahora pasa por la
  API de la propia aplicación.
- El dictado desde el móvil empareja dos dispositivos por un servicio de
  tiempo real alojado. No se ofrece en la versión descargable: el
  micrófono de la propia máquina hace lo mismo sin que salga nada.
- "Cuenta" era suscripción, tarjeta, facturas y borrado de cuenta, todo
  en un servidor. En la versión descargable muestra la licencia.
- El catálogo de 200 plantillas vive en la tabla `global_templates`, que
  en la web se siembra una vez. Aquí no hay nadie que ejecute esa
  siembra, así que la hace el almacén local al crearse; sin ella el panel
  abría sin ninguna plantilla.

## Todavía no está a la venta

La versión descargable no se ofrece en ningún sitio de la plataforma.
`/api/local/license` solo emite licencias a un administrador: cuando se
ponga a la venta, ese `requireAdmin` pasa a ser la comprobación de
suscripción que ya está escrita justo debajo.


## Los dos modelos que hay que servir

La combinación elegida para un equipo de oficina sin GPU (16 GB, 8
núcleos), que es el objetivo:

| | Fichero en `radiogen.ai/models` | Qué es | Tamaño |
|---|---|---|---|
| Texto | `radiogenia-report.gguf` | Qwen3 4B Instruct, cuantizado Q4_K_M | ~2,5 GB |
| Voz | `radiogenia-voice.bin` | Whisper large-v3-turbo, formato ggml de whisper.cpp | ~1,6 GB |

El 4B redacta la conclusión en 10-15 s con el texto apareciendo mientras
se genera, que era el objetivo. Un 8B escribe mejor pero tarda 25-30 s
en CPU, el doble de lo pedido. Para la voz, `large-v3-turbo` entiende la
terminología y los acentos bastante mejor que `small`; si el tamaño
molesta, su versión cuantizada `q5_0` baja a unos 570 MB perdiendo poco.

Los ficheros se toman de los repositorios oficiales de cada proyecto
(Qwen publica los GGUF; whisper.cpp publica los ggml) y **se renombran a
los dos nombres de la tabla**, que es lo que busca el lanzador. No he
podido descargarlos ni comprobar sus URLs desde el contenedor donde
trabajo, así que esa parte no está verificada por mí.

El servidor que los sirva tiene que responder a peticiones **Range**: es
lo que permite reanudar una descarga de gigabytes que se corta, y sin
eso un fallo al 90 % vuelve a empezar de cero.

Antes de fijar el modelo de texto conviene medirlo con casos propios,
que para eso está el banco de pruebas:

```bash
npx tsx scripts/local-model-eval.ts --cases casos.json --models qwen3:4b,qwen3:8b
```
