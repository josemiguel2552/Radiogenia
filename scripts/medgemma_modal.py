"""Ajuste fino LoRA de MedGemma 2 en Modal con los datos de A2 (mismos parámetros).

Uso (desde el flujo ajuste-medgemma.yml):
  modal run scripts/medgemma_modal.py --datos /tmp/train.jsonl --salida adaptador.tar.gz --modo prueba|completo

Los datos (informes anonimizados) viajan en memoria a la función y no se guardan
en Modal. El token de Hugging Face llega por la variable HF_TOKEN.
"""
import io, json, os, tarfile, time

import modal

MODELO = os.environ.get("MEDGEMMA_MODELO", "google/medgemma-2-E4B-it")
app = modal.App("radiogenia-medgemma")
imagen = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install("torch==2.6.0", "accelerate", "peft", "sentencepiece", "safetensors", "huggingface_hub", "pillow")
    .pip_install("transformers>=4.57")
    # Sin «kernels» del Hub: transformers los descargaría en cada arranque
    # (y Hugging Face limita las peticiones); no hacen falta para entrenar.
    .run_commands("pip uninstall -y kernels || true")
    .env({"USE_HUB_KERNELS": "0", "DISABLE_KERNEL_MAPPING": "1", "HF_HUB_DISABLE_TELEMETRY": "1"})
)


cache = modal.Volume.from_name("radiogenia-hf-cache", create_if_missing=True)


@app.function(image=imagen, gpu="L40S", timeout=3 * 3600, memory=65536, volumes={"/cache": cache})
def entrenar(datos: bytes, hf_token: str, modo: str, epocas: int = 3, tasa: float = 1e-4, lote: int = 8, rango: int = 64) -> bytes:
    import torch
    from peft import LoraConfig, get_peft_model
    import transformers as tf

    # Sin login(): su llamada «whoami» está muy limitada por Hugging Face.
    os.environ["HF_TOKEN"] = hf_token
    os.environ["HF_HOME"] = "/cache"
    t0 = time.time()
    from huggingface_hub import snapshot_download
    ruta = snapshot_download(MODELO, token=hf_token, cache_dir="/cache/hub", allow_patterns=["*.json", "*.safetensors", "*.model", "*.jinja", "*.txt"])
    cache.commit()
    tok = tf.AutoTokenizer.from_pretrained(ruta)
    modelo = None
    for clase in ("AutoModelForCausalLM", "AutoModelForImageTextToText"):
        try:
            modelo = getattr(tf, clase).from_pretrained(ruta, torch_dtype=torch.bfloat16, device_map="cuda", attn_implementation="sdpa")
            print("cargado con", clase, type(modelo).__name__, flush=True)
            break
        except Exception as e:  # noqa: BLE001
            print("no carga con", clase, ":", str(e)[:200], flush=True)
    assert modelo is not None, "no se pudo cargar el modelo"
    modelo.config.use_cache = False
    modelo.gradient_checkpointing_enable()
    modelo.enable_input_require_grads()

    nombres = sorted({n.split(".")[-1] for n, m in modelo.named_modules() if isinstance(m, torch.nn.Linear)})
    print("capas lineales:", nombres, flush=True)
    objetivo = [n for n in ("q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj") if n in nombres]
    # Solo la parte de lenguaje: se excluyen visión y audio.
    regex = r"^(?!.*(vision|audio|multi_modal|embed_vision|embed_audio)).*\.(" + "|".join(objetivo) + r")$"
    modelo = get_peft_model(modelo, LoraConfig(r=rango, lora_alpha=2 * rango, lora_dropout=0.0, target_modules=regex, task_type="CAUSAL_LM"))
    modelo.print_trainable_parameters()

    def plantilla(msgs, generar):
        kw = dict(tokenize=False, add_generation_prompt=generar)
        try:
            return tok.apply_chat_template(msgs, enable_thinking=False, **kw)
        except TypeError:
            return tok.apply_chat_template(msgs, **kw)

    ejemplos = []
    for linea in datos.decode().splitlines():
        if not linea.strip():
            continue
        m = json.loads(linea)["messages"]
        previo = plantilla(m[:-1], True)
        total = plantilla(m, False)
        ip = tok(previo, add_special_tokens=False)["input_ids"]
        it = tok(total, add_special_tokens=False)["input_ids"][:3072]
        etiquetas = [-100] * min(len(ip), len(it)) + it[len(ip):]
        ejemplos.append((it, etiquetas))
    print(f"ejemplos: {len(ejemplos)} · tokens: {sum(len(a) for a, _ in ejemplos)} · ejemplo de plantilla:\n{plantilla([{'role': 'system', 'content': 'S'}, {'role': 'user', 'content': 'U'}, {'role': 'assistant', 'content': 'A'}], False)}", flush=True)

    pasos_por_epoca = len(ejemplos) // lote
    total_pasos = 10 if modo == "prueba" else pasos_por_epoca * epocas
    opt = torch.optim.AdamW([p for p in modelo.parameters() if p.requires_grad], lr=tasa, weight_decay=0.0)
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: max(0.0, 1 - s / max(1, total_pasos)))
    import random
    rnd = random.Random(1)
    modelo.train()
    paso = 0
    while paso < total_pasos:
        orden = list(range(len(ejemplos)))
        rnd.shuffle(orden)
        for i in range(0, len(orden) - lote + 1, lote):
            if paso >= total_pasos:
                break
            perdida = 0.0
            for j in orden[i:i + lote]:
                ids, lab = ejemplos[j]
                out = modelo(input_ids=torch.tensor([ids], device="cuda"), labels=torch.tensor([lab], device="cuda"))
                (out.loss / lote).backward()
                perdida += out.loss.item() / lote
            torch.nn.utils.clip_grad_norm_(modelo.parameters(), 1.0)
            opt.step(); sched.step(); opt.zero_grad(set_to_none=True)
            paso += 1
            if paso % 20 == 0 or modo == "prueba":
                print(f"paso {paso}/{total_pasos} · pérdida {perdida:.4f} · {time.time() - t0:.0f} s", flush=True)

    modelo.save_pretrained("/tmp/adaptador")
    tok.save_pretrained("/tmp/adaptador")
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        tar.add("/tmp/adaptador", arcname="adaptador")
    print(f"terminado en {time.time() - t0:.0f} s", flush=True)
    return buf.getvalue()


@app.local_entrypoint()
def main(datos: str, salida: str, modo: str = "prueba"):
    b = entrenar.remote(open(datos, "rb").read(), os.environ["HF_TOKEN"], modo)
    open(salida, "wb").write(b)
    print("adaptador:", len(b), "bytes")
