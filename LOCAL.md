# Radiogenia en tu ordenador, sin internet

Tu informe no sale de la máquina: no hay Supabase, no hay cuenta y no hay
red. Los datos viven en un fichero JSON junto a la app.

## Qué necesitas una vez

**1. Ollama** — el motor que ejecuta el modelo. <https://ollama.com>

**2. Un modelo** (~2,5 GB, una sola descarga):

```bash
ollama pull qwen3:4b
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
| `PORT` | Otro puerto | `3000` |

## Qué funciona y qué no

| | |
|---|---|
| ✅ Redacción de hallazgos y conclusión | Contra el modelo de tu máquina |
| ✅ Plantillas, incluidas las tuyas | Guardadas en el fichero local |
| ✅ Chuletas, calculadoras, el juego | Nunca necesitaron red |
| ❌ **Dictado por voz** | Sigue necesitando conexión: la transcripción local exige un binario (whisper.cpp o Parakeet) que todavía no está integrado. Por ahora, escribe o pega los hallazgos. |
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
