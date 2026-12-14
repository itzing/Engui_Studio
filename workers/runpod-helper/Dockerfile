# syntax=docker/dockerfile:1
FROM nvidia/cuda@sha256:a99a1860ba8e2916e5c3e73b72ec4c4301653a84586e05bfc9a2aa2d58027e97 AS build
RUN apt-get update && apt-get install -y --no-install-recommends build-essential cmake curl ca-certificates libcurl4-openssl-dev && rm -rf /var/lib/apt/lists/*
# CI has the CUDA toolkit but no GPU driver. Use its link-only driver stub;
# never copy the stub into the runtime image, where RunPod supplies the driver.
RUN ln -s /usr/local/cuda/lib64/stubs/libcuda.so /usr/local/cuda/lib64/stubs/libcuda.so.1
WORKDIR /src
RUN curl -fsSL --retry 3 https://codeload.github.com/ggml-org/llama.cpp/tar.gz/767a4df74d7c5d7e955d7d202c815fe5b9401318 | tar xz --strip-components=1 && \
    cmake -B build -DGGML_CUDA=ON -DGGML_NATIVE=OFF -DCMAKE_CUDA_ARCHITECTURES=80 -DLLAMA_CURL=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_SERVER=ON -DCMAKE_BUILD_TYPE=Release -DCMAKE_EXE_LINKER_FLAGS="-Wl,-rpath-link,/usr/local/cuda/lib64/stubs" -DCMAKE_INSTALL_PREFIX=/opt/llama && \
    cmake --build build --target llama-server -j4 && mkdir -p /opt/llama/bin && cp build/bin/llama-server build/bin/*.so* /opt/llama/bin/

FROM nvidia/cuda@sha256:4a801ef9232d2b05e69df4eb8aa054dbbe2824e5499e1e6e857320bb01ac41a9 AS runtime
ENV NVIDIA_VISIBLE_DEVICES=all NVIDIA_DRIVER_CAPABILITIES=compute,utility \
    PYTHONUNBUFFERED=1 HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 \
    LD_LIBRARY_PATH=/opt/llama/bin:$LD_LIBRARY_PATH
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip curl ca-certificates libgomp1 && rm -rf /var/lib/apt/lists/*
COPY --from=build /opt/llama /opt/llama
WORKDIR /opt/engui-helper
COPY requirements.txt ./
RUN python3 -m pip install --no-cache-dir -r requirements.txt

FROM runtime AS final
COPY weights.lock.json download_models.py ./
RUN python3 download_models.py && mv .models /models
COPY secure.py handler.py tag_test.py tag_profiles.json ./
ENTRYPOINT ["python3", "/opt/engui-helper/handler.py"]
