import { randomInt } from "node:crypto";
import { requireWorkspaceId } from "@/lib/workspaces/context";
import { getPromptVersions } from "@/lib/promptVersions";
import { getVideoSourceOrientationError } from "@/lib/create/videoSourceOrientation";
import { prependVideoSourcePrompt, sourceImagePromptText, MISSING_SOURCE_PROMPT } from "@/lib/create/videoPrompt";
import { assertCredential } from "./auth";
import { modelConfiguration } from "./catalog";
import { type Authority, type VideoInput, digest, fail, findReceipt, parse, receipt } from "./core";
import { readMedia } from "./media";
import { assertModelAllowed } from "./operator-policy";
import { expandMcpPrompt, renderMcpVariant } from "./prompt";

async function dependencies(input: VideoInput) {
  await assertModelAllowed("wan22");
  const config = await modelConfiguration("wan22");
  if (!config.configured) fail("MODEL_NOT_CONFIGURED", "WAN22 endpoint or transport is not configured.");
  const image = await readMedia(input.source);
  const dimensions = image.orientation >= 5
    ? { width: image.height, height: image.width } : { width: image.width, height: image.height };
  const error = getVideoSourceOrientationError(dimensions, input, "image");
  if (error) fail("INVALID_ARGUMENT", error);
  const metadata = image.job ? parse(image.job.options) : image.provenance;
  const versions = getPromptVersions({ prompt: image.job?.prompt || metadata.prompt, options: metadata });
  const sourceImageGenerationSnapshot = {
    ...(image.asset ? { galleryAssetId: image.asset.id } : { sourceJobId: image.job!.id }),
    prompt: versions.originalPrompt,
    resolvedPrompt: versions.resolvedPrompt || versions.originalPrompt,
  };
  if (input.addPrompt && !sourceImagePromptText(sourceImageGenerationSnapshot)) fail("SOURCE_PROMPT_UNAVAILABLE", MISSING_SOURCE_PROMPT);
  return {
    modelFingerprint: config.fingerprint,
    references: [{ source: input.source, sha256: image.hash, ...dimensions, mimeType: image.mime }],
    sourceImageGenerationSnapshot,
  };
}

export async function prepareVideo(auth: Authority, input: VideoInput) {
  await assertModelAllowed("wan22");
  const prior = await findReceipt("prepare_video", input.requestKey, input);
  if (prior) return prior;
  const dep = await dependencies(input);
  const rendered = await expandMcpPrompt({ prompt: input.prompt, negativePrompt: input.negativePrompt, framing: "custom" }, null);
  const seed = input.seed ?? randomInt(0, 2147483647);
  const variant = renderMcpVariant(rendered.protectedText, rendered.characterReferences, seed);
  const prompt = prependVideoSourcePrompt(variant.prompt, dep.sourceImageGenerationSnapshot, input.addPrompt);
  if (prompt.length > 64000) fail("INVALID_ARGUMENT", "Composed prompt is too large.");
  const snapshot = {
    schemaVersion: 2, operation: "video", ...dep,
    draft: { ...input, modelId: "wan22", references: [input.source], loras: [] },
    characterReferences: rendered.characterReferences,
    stages: { basePrompt: input.prompt, sourceImagePrompt: input.addPrompt ? sourceImagePromptText(dep.sourceImageGenerationSnapshot) : "" },
    promptDependenciesDigest: digest({ expanded: rendered.expanded, characters: rendered.characterReferences }),
    variants: [{ index: 0, label: "A", seed, ...variant, prompt, negativePrompt: input.negativePrompt, settings: {
      width: input.width, height: input.height, seed, steps: input.steps, cfg: input.cfg, length: input.length,
      fps: input.fps, sigma_shift: input.sigma_shift, looped: input.looped,
    } }],
    warnings: [], estimatedCost: null, costStatus: "unknown",
  };
  const planDigest = digest(snapshot);
  return receipt("prepare_video", input.requestKey, input, async tx => {
    await assertCredential(auth.credentialId, auth.workspace.id, "generate", tx);
    const plan = await tx.mcpGenerationPlan.create({ data: {
      workspaceId: requireWorkspaceId(), credentialId: auth.credentialId, inputDigest: digest(input),
      digest: planDigest, snapshotJson: JSON.stringify(snapshot), expiresAt: new Date(Date.now() + 86400000),
    } });
    return { planId: plan.id, planDigest, expiresAt: plan.expiresAt.toISOString(), snapshot, batchId: null };
  });
}

export async function validateVideoPlan(snapshot: any) {
  const current = await dependencies(snapshot.draft);
  for (const key of ["modelFingerprint", "references", "sourceImageGenerationSnapshot"] as const)
    if (digest(current[key]) !== digest(snapshot[key])) fail("PLAN_STALE", "Video source or configuration changed. Prepare a new plan.");
  const rendered = await expandMcpPrompt({ prompt: snapshot.draft.prompt, negativePrompt: snapshot.draft.negativePrompt, framing: "custom" }, null);
  if (digest({ expanded: rendered.expanded, characters: rendered.characterReferences }) !== snapshot.promptDependenciesDigest)
    fail("PLAN_STALE", "Video prompt references changed. Prepare a new plan.");
}
