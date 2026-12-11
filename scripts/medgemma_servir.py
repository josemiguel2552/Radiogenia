"""Servidor temporal (Modal) de MedGemma 2 + adaptador LoRA, con la API de chat de
OpenAI que usa la evaluación (eval-ajuste.test.ts). Protegido con una clave que
genera el flujo en cada ejecución; se apaga al terminar la evaluación."""
import os, time

import modal

MODELO = os.environ.get("MEDGEMMA_MODELO", "google/medgemma-2-E4B-it")
app = modal.App("radiogenia-medgemma-servir")
imagen = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install("torch==2.6.0", "accelerate", "peft", "sentencepiece", "safetensors", "huggingface_hub", "fastapi[standard]", "pillow")
    .pip_install("transformers>=4.57")
    .run_commands("pip uninstall -y kernels || true")
    .env({"USE_HUB_KERNELS": "0", "DISABLE_KERNEL_MAPPING": "1", "HF_HUB_OFFLINE": "1", "HF_HUB_DISABLE_TELEMETRY": "1"})
)
cache = modal.Volume.from_name("radiogenia-hf-cache", create_if_missing=True)
adaptadores = modal.Volume.from_name("radiogenia-adaptadores", create_if_missing=True)


@app.cls(image=imagen, gpu="L40S", volumes={"/cache": cache, "/adaptadores": adaptadores},
         secrets=[modal.Secret.from_name("radiogenia-eval")], scaledown_window=180, max_containers=6, timeout=600)
class Servidor:
    """Un contenedor por GPU; la evaluación lanza varias partes a la vez."""
    @modal.enter()
    def cargar(self):
        import glob, torch, transformers as tf
        from peft import PeftModel
        ruta = sorted(glob.glob(f"/cache/hub/models--{MODELO.replace('/', '--')}/snapshots/*"))[-1]
        self.tok = tf.AutoTokenizer.from_pretrained(ruta)
        base = tf.AutoModelForCausalLM.from_pretrained(ruta, torch_dtype=torch.bfloat16, device_map="cuda")
        adapt = os.environ.get("ADAPTADOR", "")
        self.modelo = PeftModel.from_pretrained(base, f"/adaptadores/{adapt}").merge_and_unload() if adapt else base
        self.modelo.eval()

    @modal.asgi_app(label="radiogenia-medgemma")
    def web(self):
        from fastapi import FastAPI, Header, HTTPException
        api = FastAPI()

        @api.post("/v1/chat/completions")
        def chat(cuerpo: dict, authorization: str = Header(default="")):
            if authorization != f"Bearer {os.environ['CLAVE_EVAL']}":
                raise HTTPException(status_code=401)
            return self._chat(cuerpo)

        @api.get("/health")
        def salud():
            return {"ok": True}

        return api

    def _chat(self, cuerpo: dict):
        import torch
        msgs = cuerpo["messages"]
        try:
            texto = self.tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True, enable_thinking=False)
        except TypeError:
            texto = self.tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)
        ids = self.tok(texto, return_tensors="pt", add_special_tokens=False).to("cuda")
        t0 = time.time()
        with torch.no_grad():
            out = self.modelo.generate(**ids, max_new_tokens=int(cuerpo.get("max_tokens", 400)), do_sample=False)
        nuevos = out[0][ids["input_ids"].shape[1]:]
        respuesta = self.tok.decode(nuevos, skip_special_tokens=True)
        return {"choices": [{"message": {"role": "assistant", "content": respuesta}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": int(ids["input_ids"].shape[1]), "completion_tokens": int(len(nuevos))},
                "segundos_gpu": round(time.time() - t0, 2)}
