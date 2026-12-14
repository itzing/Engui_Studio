"""Local JoyTag inference. Image arrives over stdin; only machine-readable scores leave stdout.
No images, scores, file paths or exception payloads are logged.
"""
import os
import sys
from pathlib import Path

# CUDA libraries are pinned independently of the existing local helper environment.
if os.environ.get("ENGUI_JOYTAG_CUDA_LIBS") != "1":
    libs = sorted((Path(sys.prefix) / "lib/python3.12/site-packages/nvidia").glob("*/lib"))
    os.environ["LD_LIBRARY_PATH"] = ":".join(str(p) for p in libs) + ":" + os.environ.get("LD_LIBRARY_PATH", "")
    os.environ["ENGUI_JOYTAG_CUDA_LIBS"] = "1"
    os.execv(sys.executable, [sys.executable, __file__] + sys.argv[1:])

import io
import json
import time
import hashlib
import numpy as np
from PIL import Image, ImageOps
import onnxruntime as ort

ROOT = Path("/home/engui/models/joytag")
REVISION = "6b7f16331a6ccf0fdce37d5a9564715f6e772b22"
Image.MAX_IMAGE_PIXELS = 40_000_000

def prepare(data):
    with Image.open(io.BytesIO(data)) as original:
        image = ImageOps.exif_transpose(original).convert("RGB")
        size = max(image.size)
        canvas = Image.new("RGB", (size, size), (255, 255, 255))
        canvas.paste(image, ((size-image.width)//2, (size-image.height)//2))
        canvas = canvas.resize((448, 448), Image.Resampling.BICUBIC)
        values = np.asarray(canvas, dtype=np.float32) / 255.0
        values = (values - np.array([0.48145466, 0.4578275, 0.40821073], dtype=np.float32)) / np.array([0.26862954, 0.26130258, 0.27577711], dtype=np.float32)
        return np.ascontiguousarray(values.transpose(2, 0, 1)[None])

def session():
    if "CUDAExecutionProvider" not in ort.get_available_providers():
        raise ValueError("CUDA unavailable")
    options = ort.SessionOptions()
    options.log_severity_level = 4
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    engine = ort.InferenceSession(str(ROOT / "model.onnx"), sess_options=options,
        providers=[("CUDAExecutionProvider", {"device_id": 0, "cudnn_conv_algo_search": "HEURISTIC", "cudnn_conv_use_max_workspace": "0", "gpu_mem_limit": str(1536 * 1024 * 1024)})])
    if engine.get_providers()[0] != "CUDAExecutionProvider":
        raise ValueError("CUDA provider did not load")
    engine.disable_fallback()
    return engine

def infer(data):
    manifest = json.loads((ROOT / "manifest.json").read_text())
    if manifest["revision"] != REVISION: raise ValueError("Revision mismatch")
    raw = (ROOT / "top_tags.txt").read_bytes()
    if hashlib.sha256(raw).hexdigest() != manifest["files"]["top_tags.txt"]["sha256"]: raise ValueError("Vocabulary mismatch")
    tags = raw.decode().splitlines()
    if len(tags) != 5813 or len(set(tags)) != 5813: raise ValueError("Vocabulary mismatch")
    tensor = prepare(data)
    engine = session()
    start = time.monotonic()
    output = engine.run(None, {engine.get_inputs()[0].name: tensor})[0]
    elapsed = (time.monotonic() - start) * 1000
    values = np.asarray(output).reshape(-1)
    if values.shape != (5813,) or not np.isfinite(values).all(): raise ValueError("Invalid output")
    # The pinned ONNX export emits logits, matching the author's PyTorch model.
    scores = 1.0 / (1.0 + np.exp(-np.clip(values, -80.0, 80.0)))
    return {"modelRevision": REVISION, "device": "cuda", "inferenceMs": round(elapsed, 2),
        "scores": [{"tag": tag, "score": round(float(score), 7)} for tag, score in zip(tags, scores)]}

if __name__ == "__main__":
    try:
        data = sys.stdin.buffer.read(12_000_001)
        if not data or len(data) > 12_000_000: raise ValueError("Invalid image")
        print(json.dumps(infer(data), separators=(",", ":"), ensure_ascii=True))
    except Exception:
        sys.exit(2)
