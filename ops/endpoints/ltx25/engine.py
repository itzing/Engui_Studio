"""Pinned official distilled pipeline, entirely offline at worker runtime."""
import os
import time
import resource
from contextlib import contextmanager
from pathlib import Path


@contextmanager
def measured_builds(metrics):
    # Builders may nest; count only the outer boundary, not the same time twice.
    from ltx_core.loader.simple_builder import SimpleBuilder
    from ltx_core.loader.streaming_builder import StreamingBuilder
    originals = [(cls, cls.build) for cls in (SimpleBuilder, StreamingBuilder)]
    depth = 0
    elapsed = 0.0
    def wrap(original):
        def measured(*args, **kwargs):
            nonlocal depth, elapsed
            outer = depth == 0
            started = time.perf_counter()
            depth += 1
            try:
                return original(*args, **kwargs)
            finally:
                depth -= 1
                if outer:
                    elapsed += time.perf_counter() - started
        return measured
    try:
        for cls, original in originals: cls.build = wrap(original)
        yield
    finally:
        for cls, original in originals: cls.build = original
        metrics["modelBuildMs"] = round(elapsed * 1000)


class LTX25Engine:
    def __init__(self):
        import torch
        from bake_models import verify_all
        from ltx_pipelines.distilled import DistilledPipeline
        from ltx_pipelines.utils.model_paths import ModelPaths
        from ltx_pipelines.utils.types import OffloadMode
        verify_all()
        from loras import verify_baked
        verify_baked()
        if not torch.cuda.is_available():
            raise RuntimeError("CUDA_REQUIRED")
        root = Path(os.environ.get("LTX25_MODEL_ROOT", "/opt/models/LTX-2.5"))
        paths = ModelPaths.from_split(
            transformer_path=str(root / "diffusion_models/ltx-2.5-22b-distilled-transformer-bf16.safetensors"),
            text_encoder_path=str(root / "text_encoders/gemma4-12b-with-proj-ltx-2.5-bf16.safetensors"),
            video_vae_path=str(root / "vae/ltx-2.5-video-vae-conv-bf16.safetensors"),
            audio_vae_path=str(root / "vae/ltx-2.5-audio-vae-bf16.safetensors"),
        )
        self.pipeline = DistilledPipeline(
            model_paths=paths,
            spatial_upsampler_path=str(root / "latent_upscale_models/ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors"),
            loras=(), device=torch.device("cuda"), offload_mode=OffloadMode.NONE,
        )

    def __call__(self, prompt, settings, source_path, output_path):
        import torch
        from ltx_core.model.video_vae import AUTO_TILING
        from ltx_pipelines.utils.media_io import encode_media_segments
        from ltx_pipelines.utils.types import ImageConditioningInput
        images = [ImageConditioningInput.at(path=str(source_path), frame_idx=0, strength=1.0)] if source_path else []
        from loras import pipeline_for_request
        pipeline = pipeline_for_request(self.pipeline, settings.get("loras", []))
        self.metrics = {}
        torch.cuda.reset_peak_memory_stats()
        started = time.perf_counter()
        with measured_builds(self.metrics), torch.inference_mode():
            chunks, _, _ = pipeline.stream_chunks(
                prompt=prompt, seed=settings["seed"], height=settings["height"], width=settings["width"],
                frame_rate=settings["frame_rate"], num_frames=settings["length"], images=images,
                enhance_prompt=False, tiling_config=AUTO_TILING,
            )
            encode_media_segments(chunks, fps=settings["frame_rate"], output_path=str(output_path), video_chunks_number=None)

        torch.cuda.synchronize()
        total = round((time.perf_counter() - started) * 1000)
        self.metrics.update({
            "nonBuildExecutionMs": max(0, total - self.metrics["modelBuildMs"]),
            "peakCudaAllocatedMiB": round(torch.cuda.max_memory_allocated() / 1048576),
            "peakCudaReservedMiB": round(torch.cuda.max_memory_reserved() / 1048576),
            "peakProcessRssMiB": round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024),
            "gpu": torch.cuda.get_device_name(),
        })
