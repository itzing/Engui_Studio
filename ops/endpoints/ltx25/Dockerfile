FROM python@sha256:57cd7c3a7a273101a6485ba99423ee568157882804b1124b4dd04266317710de AS runtime
SHELL ["/bin/bash", "-o", "pipefail", "-c"]
ENV UV_PYTHON_INSTALL_DIR=/opt/python UV_CACHE_DIR=/tmp/uv-cache \
    HF_HUB_DISABLE_TELEMETRY=1 DO_NOT_TRACK=1 TOKENIZERS_PARALLELISM=false \
    PYTHONUNBUFFERED=1 HF_XET_CHUNK_CACHE_SIZE_BYTES=0 HF_XET_CACHE=/tmp/hf-xet \
    NVIDIA_VISIBLE_DEVICES=all NVIDIA_DRIVER_CAPABILITIES=compute,utility \
    LTX25_MODEL_ROOT=/opt/models/LTX-2.5
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl libgomp1 libgl1 libglib2.0-0 libsm6 libxext6 && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/engui-ltx25
COPY requirements.lock pins.json ./
RUN python3 -m pip install --no-cache-dir uv==0.13.9 && uv venv --python 3.12 /opt/venv && \
    uv pip sync --python /opt/venv/bin/python --require-hashes --extra-index-url https://download.pytorch.org/whl/cu128 --index-strategy unsafe-best-match requirements.lock && \
    mkdir -p /opt/ltx && REV=$(python3 -c 'import json; print(json.load(open("pins.json"))["ltx_code"])') && \
    curl -fsSL --retry 3 "https://codeload.github.com/Lightricks/LTX-2/tar.gz/$REV" | tar xz --strip-components=1 -C /opt/ltx && \
    rm -rf /tmp/uv-cache /root/.cache/pip
ENV PATH=/opt/venv/bin:$PATH PYTHONPATH=/opt/ltx/packages/ltx-core/src:/opt/ltx/packages/ltx-pipelines/src
RUN python -c "import torch, transformers, runpod; from ltx_pipelines.distilled import DistilledPipeline; from ltx_pipelines.utils.media_io import encode_media_segments; from ltx_core.model.video_vae import AUTO_TILING; print('Offline runtime imports passed', torch.__version__)"

COPY secure.py handler.py ./
COPY tests ./tests
RUN python -m unittest discover -s tests -v

FROM runtime AS models
COPY weights.lock.json bake_models.py ./
RUN --mount=type=secret,id=hf_token,required=true python bake_models.py transformer && rm -rf /tmp/hf-xet /opt/models/LTX-2.5/.cache
RUN --mount=type=secret,id=hf_token,required=true python bake_models.py text-encoder && rm -rf /tmp/hf-xet /opt/models/LTX-2.5/.cache
RUN --mount=type=secret,id=hf_token,required=true python bake_models.py video-vae && rm -rf /tmp/hf-xet /opt/models/LTX-2.5/.cache
RUN --mount=type=secret,id=hf_token,required=true python bake_models.py audio-vae && rm -rf /tmp/hf-xet /opt/models/LTX-2.5/.cache
RUN --mount=type=secret,id=hf_token,required=true python bake_models.py spatial-upscaler && rm -rf /tmp/hf-xet /opt/models/LTX-2.5/.cache

FROM models AS worker
COPY secure.py handler.py engine.py ./
COPY tests ./tests
COPY licenses ./licenses
ENV HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_HOME=/tmp/huggingface
RUN python bake_models.py verify && python -m unittest discover -s tests -v
ENTRYPOINT ["/opt/venv/bin/python", "/opt/engui-ltx25/handler.py"]
