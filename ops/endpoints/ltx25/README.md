# LTX-2.5 selectable baked adapters

`Dockerfile.loras` extends the pinned, private production base image. No runtime model downloads or network volume. Registry access to that base is required. Existing endpoint secrets remain runtime-only; never bake them.

1. Run `python download_loras.py /tmp/ltx-lora-sources` to retrieve exactly the public files in `loras.lock.json`.
2. In the base image, run `bake_loras.py SOURCE OUTPUT BASE_TRANSFORMER`, mounting sources read-only and OUTPUT as this build context's `baked-loras/`. This validates every layer and writes the normalized SynthP, original DR34ML4Y and manifest. Set output files readable by the build user (safetensors writes mode0600 by default).
3. Build with `docker build -f Dockerfile.loras -t PRIVATE_TAG .`. Build must pass baked asset checks and the contract suite. No weights are committed to Git.
4. Perform bounded synthetic I2V baseline/either/both/switch-back checks before exposing new client controls. Use the existing protected transport and idle/release guards; preserve previous image digest for rollback.

`Dockerfile` and weights/runtime locks record the original base recipe. Adapted files remain separate from the base transformer. API selections are only `{id,weight}` from the fixed catalog; no path/URL inputs.

Before sending adapter requests, verify the live worker image and version via `GET /v2/serverless/{id}/workers`. An endpoint image PATCH may leave an older worker serving jobs. With an idle queue, drain old workers, start the candidate and verify its version before testing; restore the original worker bounds/idle timeout afterwards. Config readback alone is not rollout proof.

The root `Dockerfile` is the historical base recipe for reference, not the tested build entry point for this adapter release; use `Dockerfile.loras` and the pinned existing base image as described above.
