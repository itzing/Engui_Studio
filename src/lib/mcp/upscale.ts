import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { requireWorkspaceId } from "@/lib/workspaces/context";
import { assertCredential } from "./auth";
import { openOriginal } from "./artifacts";
import { modelConfiguration } from "./catalog";
import { type Authority, type MediaRef, type UpscaleInput, digest, fail, findReceipt, receipt } from "./core";
import { readMedia, resolveMedia } from "./media";
import { assertModelAllowed } from "./operator-policy";

const maxVideoBytes = 256 * 1024 * 1024;
async function videoDimensions(bytes: Buffer): Promise<{ width: number; height: number }> {
  // No caller paths/URLs or shell. Probe only the owned bytes with network protocols disabled.
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = execFile("ffprobe", ["-v", "error", "-protocol_whitelist", "pipe", "-select_streams", "v:0",
      "-show_entries", "stream=codec_type,width,height", "-of", "json", "-i", "pipe:0"],
    { timeout: 10000, maxBuffer: 65536, encoding: "utf8" }, (error, output) => error ? reject(error) : resolve(output));
    child.stdin?.on("error", () => { /* ffprobe may finish before consuming the entire file. */ });
    child.stdin?.end(bytes);
  }).catch(() => fail("MEDIA_UNAVAILABLE", "The original could not be read as a supported video."));
  let stream;
  try { stream = JSON.parse(stdout).streams?.[0]; } catch { /* handled below */ }
  if (stream?.codec_type !== "video" || !Number.isSafeInteger(stream.width) || !Number.isSafeInteger(stream.height)
      || stream.width < 1 || stream.height < 1 || stream.width * stream.height > 40000000)
    fail("MEDIA_UNAVAILABLE", "Video dimensions are unavailable or exceed 40 megapixels.");
  return { width: stream.width, height: stream.height };
}
export async function readUpscaleSource(source: MediaRef) {
  const resolved = await resolveMedia(source, true);
  const mediaType = resolved.asset?.type || resolved.job?.type;
  if (mediaType === "image") {
    const image = await readMedia(source);
    const ext = image.mime === "image/jpeg" ? "jpg" : image.mime === "image/webp" ? "webp" : "png";
    return { bytes: image.bytes, filename: "source." + ext, snapshot: {
      source, mediaType: "image" as const, sha256: image.hash, byteLength: image.bytes.length,
      width: image.width, height: image.height, mimeType: image.mime,
    } };
  }
  if (mediaType !== "video") fail("INVALID_ARGUMENT", "Upscale requires an image or video source.");
  const file = await openOriginal(source, maxVideoBytes);
  try {
    if (!file.mimeType.startsWith("video/")) fail("MEDIA_UNAVAILABLE", "Unsupported video container. Use MP4, WebM, MOV or MKV.");
    const bytes = Buffer.alloc(file.byteLength + 1);
    let total = 0;
    while (total < bytes.length) {
      const read = await file.handle.read(bytes, total, bytes.length - total, total);
      if (!read.bytesRead) break;
      total += read.bytesRead;
    }
    const original = bytes.subarray(0, total);
    if (total !== file.byteLength || createHash("sha256").update(original).digest("hex") !== file.sha256)
      fail("MEDIA_UNAVAILABLE", "Original video changed while reading.");
    const dimensions = await videoDimensions(original);
    return { bytes: original, filename: file.filename, snapshot: {
      source, mediaType: "video" as const, sha256: file.sha256, byteLength: total,
      ...dimensions, mimeType: file.mimeType,
    } };
  } finally { await file.handle.close(); }
}
async function dependencies(input: UpscaleInput) {
  // Resolve ownership and policy before reading potentially large media.
  const resolved = await resolveMedia(input.source, true);
  const type = resolved.asset?.type || resolved.job?.type;
  if (type !== "image" && type !== "video") fail("INVALID_ARGUMENT", "Upscale requires an image or video source.");
  if (input.frameInterpolation && type !== "video") fail("INVALID_ARGUMENT", "Frame interpolation is video-only.");
  const modelId = type === "video" ? "video-upscale" : "upscale";
  await assertModelAllowed(modelId);
  const config = await modelConfiguration(modelId);
  if (!config.configured) fail("MODEL_NOT_CONFIGURED", "The upscale endpoint or transport is not configured.");
  const media = await readUpscaleSource(input.source);
  return { modelId, source: media.snapshot, modelFingerprint: config.fingerprint };
}
export async function prepareUpscale(auth: Authority, input: UpscaleInput) {
  const prior = await findReceipt("prepare_upscale", input.requestKey, input);
  if (prior) { await assertModelAllowed(prior.snapshot.draft.modelId); return prior; }
  const dep = await dependencies(input);
  const snapshot = {
    schemaVersion: 2, operation: "upscale", ...dep,
    draft: { ...input, modelId: dep.modelId, references: [], loras: [] },
    characterReferences: [],
    variants: [{ index: 0, label: "A", seed: null, prompt: "", negativePrompt: "", settings: {
      media_type: dep.source.mediaType, frame_interpolation: input.frameInterpolation,
      task_type: input.frameInterpolation ? "upscale_and_interpolation" : "upscale",
    } }],
    warnings: ["Scale and upscale model use endpoint defaults; no generative prompt or LoRA controls."],
    estimatedCost: null, costStatus: "unknown",
  };
  const planDigest = digest(snapshot);
  return receipt("prepare_upscale", input.requestKey, input, async tx => {
    await assertCredential(auth.credentialId, auth.workspace.id, "generate", tx);
    const plan = await tx.mcpGenerationPlan.create({ data: {
      workspaceId: requireWorkspaceId(), credentialId: auth.credentialId, inputDigest: digest(input),
      digest: planDigest, snapshotJson: JSON.stringify(snapshot), expiresAt: new Date(Date.now() + 86400000),
    } });
    return { planId: plan.id, planDigest, expiresAt: plan.expiresAt.toISOString(), snapshot, batchId: null };
  });
}
export async function validateUpscalePlan(snapshot: any) {
  const current = await dependencies(snapshot.draft);
  if (current.modelId !== snapshot.draft.modelId || digest(current.source) !== digest(snapshot.source)
      || current.modelFingerprint !== snapshot.modelFingerprint)
    fail("PLAN_STALE", "The upscale source or configuration changed. Prepare a new plan.");
}
