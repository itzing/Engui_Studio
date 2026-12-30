"""Secure-only LTX-2.5 T2V/I2V queue worker; importable without a GPU."""
import io
import json
import logging
import math
import os
import tempfile
import threading
import time
from pathlib import Path

from PIL import Image, ImageOps
from loras import selections_from
from secure import MODEL, ROOT, MAX_IMAGE, InvalidRequest, require, key_from_env, binding_from, decrypt, encrypt, storage_key, S3Store

Image.MAX_IMAGE_PIXELS = 40_000_000
_ENGINE = None
_LOCK = threading.Lock()
MAX_VIDEO = 256 * 1024 * 1024


def settings_from(payload):
    require(isinstance(payload, dict) and set(payload) == {"prompt", "generation"}, "Authenticated prompt and generation settings are required")
    prompt, settings = payload["prompt"], payload["generation"]
    require(isinstance(prompt, str) and 0 < len(prompt.strip()) <= 16000, "Invalid prompt")
    require(isinstance(settings, dict) and {"width", "height", "seed", "length", "frame_rate"} <= set(settings) <= {"width", "height", "seed", "length", "frame_rate", "loras"}, "Invalid generation settings")
    for key in ("width", "height"):
        require(type(settings[key]) is int and 256 <= settings[key] <= 1280 and settings[key] % 64 == 0, "Dimensions must be multiples of64 within256..1280")
    require(settings["width"] * settings["height"] <= 983040, "At most983040 output pixels are supported")
    require(type(settings["seed"]) is int and 0 <= settings["seed"] <= 2147483647, "Invalid seed")
    require(type(settings["length"]) is int and 9 <= settings["length"] <= 257 and (settings["length"] - 1) % 8 == 0, "Frame count must be8k+1 within9..257")
    require(type(settings["frame_rate"]) in (int, float) and math.isfinite(settings["frame_rate"]) and settings["frame_rate"] in (24, 25, 30), "Frame rate must be24,25 or30")
    selected = selections_from(settings.get("loras", []))
    return prompt, {**settings, "loras": selected}


def decode_image(data):
    require(len(data) <= MAX_IMAGE, "Image exceeds input limit")
    try:
        with Image.open(io.BytesIO(data)) as original:
            require(original.format in ("PNG", "JPEG", "WEBP") and getattr(original, "n_frames", 1) == 1, "Only static PNG/JPEG/WebP images are supported")
            require(original.width * original.height <= 40_000_000, "Image exceeds pixel limit")
            original.load()
            return ImageOps.exif_transpose(original).convert("RGB")
    except InvalidRequest:
        raise
    except Exception:
        raise InvalidRequest("Image cannot be decoded") from None


def process(job, engine, store, master):
    data = job.get("input")
    require(isinstance(data, dict) and set(data) <= {"_secure", "media_inputs", "transport_request"}, "Only protected transport input is accepted")
    binding = binding_from(data.get("_secure"))
    try:
        payload = json.loads(decrypt(master, data["_secure"], binding))
    except (UnicodeError, json.JSONDecodeError):
        raise InvalidRequest("Invalid authenticated payload") from None
    prompt, settings = settings_from(payload)
    descriptors = data.get("media_inputs", [])
    require(isinstance(descriptors, list) and len(descriptors) <= 1, "At most one source image is supported")
    tr = data.get("transport_request", {})
    require(isinstance(tr, dict) and tr.get("output_dir", "").rstrip("/") == ROOT.rstrip("/"), "Invalid output directory")
    output_path = ROOT + tr.get("output_file_name", "")
    out_key = storage_key(output_path, binding, "output")
    with tempfile.TemporaryDirectory(prefix="ltx25-job-") as temporary:
        source = None
        if descriptors:
            descriptor = descriptors[0]
            require(isinstance(descriptor, dict) and descriptor.get("role") == "source_image" and descriptor.get("kind") == "image", "Expected one source image")
            expected = {**binding, "role": "source_image", "kind": "image"}
            key = storage_key(descriptor.get("storage_path"), binding, "input")
            image = decode_image(decrypt(master, descriptor.get("envelope"), expected, store.read(key)))
            require(((image.width > image.height) - (image.width < image.height)) == ((settings["width"] > settings["height"]) - (settings["width"] < settings["height"])), "Source and output orientation must match")
            source = Path(temporary) / "source.png"
            image.save(source, format="PNG")
        output = Path(temporary) / "result.mp4"
        with _LOCK:
            engine(prompt, settings, source, output)
        require(output.is_file() and 16 <= output.stat().st_size <= MAX_VIDEO, "Invalid video output")
        body = output.read_bytes()
        require(body[4:8] == b"ftyp", "Expected MP4 output")
        out_binding = {**binding, "direction": "endpoint_to_engui", "role": "result", "kind": "video"}
        envelope, ciphertext = encrypt(master, out_binding, body)
        store.write(out_key, ciphertext)
    return {"transport_result": {"status": "completed", "result_media": {"kind": "video", "mime": "video/mp4", "storage_path": output_path, "envelope": envelope}}}


def handler(job):
    global _ENGINE
    started = time.perf_counter()
    stage = "secure_input"
    timings = {"pipelineInitMs": 0, "pipelineExecutionMs": 0, "pipelineWasInitialized": _ENGINE is not None}
    try:
        def generate(*args):
            global _ENGINE
            nonlocal stage
            if _ENGINE is None:
                stage = "model_initialization"
                since = time.perf_counter()
                from engine import LTX25Engine
                _ENGINE = LTX25Engine()
                timings["pipelineInitMs"] = round((time.perf_counter() - since) * 1000)
            stage = "inference"
            since = time.perf_counter()
            try:
                _ENGINE(*args)
            finally:
                timings["pipelineExecutionMs"] = round((time.perf_counter() - since) * 1000)
            timings.update(getattr(_ENGINE, "metrics", {}))
            stage = "secure_output"
        result = process(job, generate, S3Store(), key_from_env())
        timings["handlerMs"] = round((time.perf_counter() - started) * 1000)
        result["transport_result"]["timings"] = timings
        print(json.dumps({"event": "generation_completed", **timings}), flush=True)
        return result
    except InvalidRequest as error:
        return {"transport_result": {"status": "failed", "error": {"code": "INVALID_SECURE_REQUEST", "message": str(error)}}}
    except Exception as error:
        timings["handlerMs"] = round((time.perf_counter() - started) * 1000)
        diagnostics = {"stage": stage, "exceptionType": type(error).__name__}
        print(json.dumps({"event": "generation_failed", **diagnostics, **timings}), flush=True)
        return {"transport_result": {"status": "failed", "timings": timings, "error": {"code": "LTX25_FAILED", "message": "LTX-2.5 execution failed.", "diagnostics": diagnostics}}}


if __name__ == "__main__":
    import runpod
    logging.getLogger("ltx_core").setLevel(logging.ERROR)
    logging.getLogger("ltx_pipelines").setLevel(logging.ERROR)
    key_from_env()
    runpod.serverless.start({"handler": handler})
