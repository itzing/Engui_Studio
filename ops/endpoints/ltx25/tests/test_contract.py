import io
import json
import os
import unittest
from pathlib import Path
from PIL import Image
from handler import process, settings_from, handler
from secure import encrypt, decrypt, InvalidRequest, ROOT

MASTER = bytes(range(32))
BINDING = dict(job_id="synthetic-job", model_id="ltx25", attempt_id="synthetic-attempt", direction="engui_to_endpoint")
SETTINGS = dict(width=768, height=512, seed=7, length=121, frame_rate=24)
VIDEO = b"\x00\x00\x00\x18ftypisom" + bytes(32)
class Store:
    def __init__(self): self.data = {}
    def read(self, key): return self.data[key]
    def write(self, key, data): self.data[key] = data

def request(settings=None):
    env, _ = encrypt(MASTER, BINDING, json.dumps(dict(prompt="A blue cube on a plain table. No music.", generation=settings or SETTINGS)).encode(), structured=True)
    return dict(input=dict(_secure=env, media_inputs=[], transport_request=dict(output_dir=ROOT, output_file_name="synthetic-job__synthetic-attempt__output__result.mp4.enc")))

class Contract(unittest.TestCase):
    def run_job(self, job, store=None):
        calls = []
        def engine(prompt, settings, source, output):
            calls.append((prompt, settings, source, output))
            output.write_bytes(VIDEO)
        store = store or Store()
        result = process(job, engine, store, MASTER)
        media = result["transport_result"]["result_media"]
        out_binding = dict(BINDING, direction="endpoint_to_engui", role="result", kind="video")
        self.assertEqual(decrypt(MASTER, media["envelope"], out_binding, store.data[media["storage_path"][len("/runpod-volume/"):]]), VIDEO)
        self.assertFalse(calls[0][3].exists())
        return calls
    def test_text_to_video_encrypted_result_and_cleanup(self):
        self.assertIsNone(self.run_job(request())[0][2])
    def test_image_to_video_and_cleanup(self):
        job, store = request(), Store()
        buf = io.BytesIO(); Image.new("RGB", (80, 60), "blue").save(buf, "PNG")
        envelope, ciphertext = encrypt(MASTER, dict(BINDING, role="source_image", kind="image"), buf.getvalue())
        path = ROOT + "synthetic-job__synthetic-attempt__input__source.enc"
        store.data[path[len("/runpod-volume/"):]] = ciphertext
        job["input"]["media_inputs"] = [dict(role="source_image", kind="image", storage_path=path, envelope=envelope)]
        calls = self.run_job(job, store)
        self.assertFalse(calls[0][2].exists())
    def test_square_source_rejects_landscape_output(self):
        job, store = request(), Store()
        buf = io.BytesIO(); Image.new("RGB", (64, 64), "blue").save(buf, "PNG")
        envelope, ciphertext = encrypt(MASTER, dict(BINDING, role="source_image", kind="image"), buf.getvalue())
        path = ROOT + "synthetic-job__synthetic-attempt__input__source.enc"
        store.data[path[len("/runpod-volume/"):]] = ciphertext
        job["input"]["media_inputs"] = [dict(role="source_image", kind="image", storage_path=path, envelope=envelope)]
        with self.assertRaises(InvalidRequest): process(job, None, store, MASTER)
    def test_plaintext_is_rejected(self):
        job = request(); job["input"]["prompt"] = "plaintext"
        with self.assertRaises(InvalidRequest): process(job, None, Store(), MASTER)
    def test_wrong_model_rejected(self):
        job = request(); job["input"]["_secure"]["binding"]["model_id"] = "ltx2"
        with self.assertRaises(InvalidRequest): process(job, None, Store(), MASTER)
    def test_cross_attempt_output_rejected(self):
        job = request(); job["input"]["transport_request"]["output_file_name"] = "other__attempt__output__video.enc"
        with self.assertRaises(InvalidRequest): process(job, None, Store(), MASTER)
    def test_invalid_dimension_frame_seed_and_fps(self):
        for update in [dict(width=720), dict(width=1280,height=1280), dict(length=128), dict(length=265),dict(seed=-1),dict(frame_rate=60),dict(seed=True)]:
            with self.subTest(update=update), self.assertRaises(InvalidRequest):
                settings_from(dict(prompt="Synthetic",generation=dict(SETTINGS,**update)))
    def test_engine_failure_cleans_temporary_files(self):
        seen=[]
        def engine(prompt,settings,source,output):
            seen.append(output.parent); output.write_bytes(b"partial"); raise RuntimeError("synthetic failure")
        with self.assertRaises(RuntimeError): process(request(),engine,Store(),MASTER)
        self.assertFalse(seen[0].exists())
    def test_non_video_output_rejected(self):
        def engine(prompt,settings,source,output): output.write_bytes(b"not a video"*4)
        with self.assertRaises(InvalidRequest): process(request(),engine,Store(),MASTER)

if __name__ == "__main__": unittest.main()
