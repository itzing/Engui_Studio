import { identitySnapshot } from "@/lib/datasetStudio/schema";
import { assertModelAllowed } from "./operator-policy";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { workspaceContext } from "@/lib/workspaces/context";
import { withWorkspaceActivity } from "@/lib/workspaces/activity";
import {
  submitPreparedGeneration,
  type PreparedSubmission,
} from "@/lib/generation/submitFormData";
import { settleCancelledUnknownBatch } from "@/lib/uncertainJobs";
import { requestJobCancellation } from "@/lib/jobManagement";
import { assertCredential } from "./auth";
import { loadPlan, validatePlan } from "./plans";
import { readUpscaleSource } from "./upscale";
import { readMedia } from "./media";
import { readMask } from "./masks";
import { readRegionalMask } from "./regional";
import { preserveVariant } from "./curation";
import { fail, parse } from "./core";

// Only this adapter crosses the paid provider boundary. Tests inject an isolated fake.
export const providerAdapter: {
  submit: (form: FormData, prepared: PreparedSubmission) => Promise<Response>;
  cancel: (job: any) => Promise<void>;
} = {
  submit: submitPreparedGeneration,
  cancel: requestJobCancellation,
};
async function reconcile(workspaceId: string) {
  const cancelled = await prisma.mcpGenerationBatch.findMany({where:{workspaceId,cancelledAt:{not:null},variants:{some:{state:"submission_unknown"}}},select:{id:true}});
  for (const b of cancelled) await settleCancelledUnknownBatch(b.id);
  const rows = await prisma.mcpGenerationVariant.findMany({
    where: {
      workspaceId,
      OR: [
        {
          state: {
            in: [
              "submitting",
              "submission_unknown",
              "running",
              "cancel_requested",
            ],
          },
        },
        { state: "succeeded", assetId: null },
      ],
    },
    include: { batch: true },
  });
  for (const v of rows) {
    const job = await prisma.job.findFirst({ where: { id: v.jobId } });
    const remote = v.providerJobId || job?.runpodJobId;
    if (job?.status === "completed")
      await prisma.mcpGenerationVariant.update({
        where: { id: v.id },
        data: { state: "succeeded", errorCode: null },
      });
    else if (job && ["failed", "cancelled", "canceled"].includes(job.status))
      await prisma.mcpGenerationVariant.updateMany({
        where: { id:v.id, state:v.state },
        data: {state:job.status !== "failed" || job.error === "cancelled" ? "cancelled" : "failed",errorCode:job.error === "cancelled" ? null : "PROVIDER_REJECTED"},
      });
    else if (remote) {
      if (job && ["submission_unknown", "queueing_up"].includes(job.status))
        await prisma.job.update({
          where: { id: job.id },
          data: { runpodJobId: remote, status: "queued" },
        });
      if (job?.status === "failed")
        await prisma.mcpGenerationVariant.update({
          where: { id: v.id },
          data: {
            state: job.error === "cancelled" ? "cancelled" : "failed",
            errorCode: job.error === "cancelled" ? null : "PROVIDER_REJECTED",
          },
        });
      else if (job && ["cancelled", "canceled"].includes(job.status))
        await prisma.mcpGenerationVariant.update({
          where: { id: v.id },
          data: { state: "cancelled" },
        });
      else {
        await prisma.mcpGenerationVariant.update({
          where: { id: v.id },
          data: {
            providerJobId: remote,
            state: v.batch.cancelledAt ? "cancel_requested" : "running",
          },
        });
        if (
          v.batch.cancelledAt &&
          job &&
          (!v.cancelSentAt || Date.now() - v.cancelSentAt.getTime() > 60000)
        ) {
          try {
            await providerAdapter.cancel(job);
            await prisma.mcpGenerationVariant.update({
              where: { id: v.id },
              data: { cancelSentAt: new Date() },
            });
          } catch {
            /* Retry cancellation only; never resubmit generation. */
          }
        }
      }
    } else if (
      v.state === "submitting" &&
      (!v.leaseUntil || v.leaseUntil.getTime() < Date.now())
    ) {
      const unknown = !!v.boundaryAt;
      await prisma.mcpGenerationVariant.update({
        where: { id: v.id },
        data: {
          state: unknown ? "submission_unknown" : "failed",
          errorCode: unknown ? "SUBMISSION_UNKNOWN" : "PREPARATION_INTERRUPTED",
        },
      });
      if (job)
        await prisma.job.update({
          where: { id: job.id },
          data: {
            status: unknown ? "submission_unknown" : "failed",
            error: unknown
              ? "MCP submission acceptance unknown"
              : "MCP preparation interrupted",
          },
        });
    }
    const current = await prisma.mcpGenerationVariant.findFirst({
      where: { id: v.id },
    });
    if (current?.state === "succeeded" && !current.assetId) {
      try {
        await preserveVariant(current);
      } catch {
        await prisma.mcpGenerationVariant.update({
          where: { id: v.id },
          data: { preservationState: "failed" },
        });
      }
    }
  }
}
async function claim(workspaceId: string) {
  return prisma.$transaction(async (tx) => {
    if (
      await tx.mcpGenerationVariant.count({
        where: { workspaceId, state: "submitting" },
      })
    )
      return null;
    const v = await tx.mcpGenerationVariant.findFirst({
      where: {
        workspaceId,
        state: "queued",
        batch: {
          cancelledAt: null,
          variants: { none: { state: "submission_unknown" } },
        },
      },
      orderBy: [{ createdAt: "asc" }, { index: "asc" }],
      include: { batch: true },
    });
    if (!v) return null;
    const token = randomUUID();
    const changed = await tx.mcpGenerationVariant.updateMany({
      where: { id: v.id, state: "queued" },
      data: {
        state: "submitting",
        dispatchToken: token,
        leaseUntil: new Date(Date.now() + 180000),
      },
    });
    return changed.count ? { ...v, dispatchToken: token } : null;
  });
}
async function dispatch(v: any) {
  const workspaceId = v.workspaceId;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let boundaryPolicyFailure: unknown;
  try {
    await assertCredential(v.batch.credentialId, workspaceId);
    const plan = await loadPlan(v.batch.planId);
    await validatePlan(plan, false);
    const d = plan.snapshot.draft,
      p = plan.snapshot.variants[v.index];
    const identity = plan.snapshot.datasetStudio ? identitySnapshot.parse(plan.snapshot.datasetStudio) : null;
    if (identity && (process.env.ENGUI_DATASET_STUDIO_ENABLED !== "1"
        || d.modelId !== "krea2-turbo" || d.references.length !== 1 || p.settings.cfg !== 1
        || d.negativePrompt)) fail("MODEL_UNAVAILABLE", "Dataset Identity Edit is not available for this plan.");
    const form = new FormData();
    for (const [key, value] of Object.entries({
      userId: "user-with-settings",
      workspaceId,
      modelId: d.modelId,
      jobId: v.jobId,
      language: "en",
      prompt: p.prompt,
      randomizeSeed: "false",
      ...p.settings,
      ...(d.negativePrompt !== undefined
        ? { negativePrompt: d.negativePrompt }
        : {}),
      ...(d.mode === "image_to_image" ? { task_type: "image_to_image" } : {}),
    }))
      form.set(key, String(value));
    if (plan.snapshot.operation === "video" && plan.snapshot.sourceImageGenerationSnapshot) {
      form.set("sourceImageGenerationSnapshot", JSON.stringify(plan.snapshot.sourceImageGenerationSnapshot));
    }
    if (plan.snapshot.operation === "upscale") {
      const media = await readUpscaleSource(d.source);
      if (media.snapshot.sha256 !== plan.snapshot.source.sha256)
        fail("PLAN_STALE", "Upscale source bytes changed.");
      form.set(media.snapshot.mediaType, new File([new Uint8Array(media.bytes)], media.filename, { type: media.snapshot.mimeType }));
    }
    for (let i = 0; i < d.references.length; i++) {
      const image = await readMedia(d.references[i]);
      if (image.hash !== plan.snapshot.references[i].sha256)
        fail("PLAN_STALE", "Reference bytes changed.");
      form.set(
        i ? "image2" : "image",
        new File([new Uint8Array(image.bytes)], `reference-${i + 1}.png`, {
          type: image.mime,
        }),
      );
    }
    if (d.mask) {
      const mask = await readMask(d.mask, plan.snapshot.references[0].width, plan.snapshot.references[0].height);
      if (mask.snapshot.sha256 !== plan.snapshot.mask?.sha256 || mask.snapshot.sourceSha256 !== plan.snapshot.mask?.sourceSha256)
        fail("PLAN_STALE", "Mask bytes changed.");
      form.set("editMask", new File([new Uint8Array(mask.bytes)], "edit-mask.png", { type: "image/png" }));
    }
    let regional: PreparedSubmission["regional"];
    if (d.regions) {
      if (identity || !p.regions || p.regions.length !== d.regions.length)
        fail("PLAN_STALE", "Missing frozen region prompts.");
      const regions = [];
      for (let i=0;i<d.regions.length;i++) {
        const mask=await readRegionalMask(d.regions[i].mask,d.width,d.height);
        if (mask.snapshot.sha256 !== plan.snapshot.regions[i].mask.sha256 ||
            mask.snapshot.sourceSha256 !== plan.snapshot.regions[i].mask.sourceSha256)
          fail("PLAN_STALE","A regional mask changed.");
        regions.push({prompt:p.regions[i].prompt,loraCount:d.regions[i].loras.length,maskBytes:mask.bytes,maskSha256:mask.snapshot.sha256});
      }
      regional={globalLoraCount:d.loras.length,regions};
    }
    if (d.modelId === "ltx25") {
      form.delete("loras");
      for (const [i, lora] of (p.settings.loras || []).entries()) {
        form.set(`ltxLora${i + 1}`, lora.id);
        form.set(`ltxLoraWeight${i + 1}`, String(lora.weight));
      }
    }
    const allLoras = d.modelId === "ltx25" ? [] : [...d.loras, ...(d.regions || []).flatMap((r: any)=>r.loras)];
    for (let i = 0; i < allLoras.length; i++) {
      const l = await prisma.loRA.findFirst({
        where: { id: allLoras[i].id, lifecycle: "active" },
      });
      if (!l?.sourceKey) fail("PLAN_STALE", "LoRA changed.");
      form.set(i ? `lora${i + 1}` : "lora", l.sourceKey);
      form.set(
        i ? `loraWeight${i + 1}` : "loraWeight",
        String(allLoras[i].weight),
      );
    }
    heartbeat = setInterval(() => {
      void prisma.mcpGenerationVariant
        .updateMany({
          where: {
            id: v.id,
            dispatchToken: v.dispatchToken,
            state: "submitting",
          },
          data: { leaseUntil: new Date(Date.now() + 180000) },
        })
        .catch(() => undefined);
    }, 30000);
    heartbeat.unref?.();
    await withWorkspaceActivity(workspaceId, "mcp-dispatch", async () => {
      const response = await providerAdapter.submit(form, {
        prompt: p.prompt,
        ...(plan.snapshot.operation === "video" ? { video: { addPrompt: d.addPrompt, inputVideoPrompt: d.prompt } } : {}),
        ...(plan.snapshot.operation === "upscale" ? { upscale: true, ...(plan.snapshot.controls ? { upscaleControls: plan.snapshot.controls } : {}) } : {}),
        ...(identity ? { identityEdit: identity.controls } : {}),
        ...(regional ? { regional } : {}),
        metadata: {
          planId: plan.id,
          batchId: v.batchId,
          variantId: v.id,
          variantIndex: v.index,
          snapshot: plan.snapshot,
        },
        beforeProviderSubmit: async (evidence) => {
          try { await assertModelAllowed(d.modelId); }
          catch (error) { boundaryPolicyFailure = error; throw error; }
          await prisma.$transaction(async (tx) => {
            await assertCredential(
              v.batch.credentialId,
              workspaceId,
              "generate",
              tx,
            );
            const b = await tx.mcpGenerationBatch.findFirst({
              where: { id: v.batchId },
            });
            if (!b || b.cancelledAt)
              fail("CANCELLED", "Batch was cancelled before dispatch.");
            const updated = await tx.mcpGenerationVariant.updateMany({
              where: {
                id: v.id,
                dispatchToken: v.dispatchToken,
                state: "submitting",
                boundaryAt: null,
                leaseUntil: { gt: new Date() },
              },
              data: {
                boundaryAt: new Date(),
                leaseUntil: new Date(Date.now() + 180000),
              },
            });
            if (updated.count !== 1)
              fail("SUBMISSION_UNKNOWN", "Dispatch ownership lost.");
            await tx.job.update({
              where: { id: v.jobId },
              data: {
                endpointId: evidence.endpointId,
                secureState: evidence.secureState
                  ? JSON.stringify(evidence.secureState)
                  : null,
              },
            });
          });
        },
        afterProviderAccepted: async (remote) => {
          const lateStop = await prisma.$transaction(async (tx) => {
            const current = await tx.mcpGenerationVariant.findFirst({where:{id:v.id}});
            const job = await tx.job.findFirst({ where: { id: v.jobId } });
            if (current?.state === "abandoned" || current?.state === "cancelled") {
              await tx.mcpGenerationVariant.update({where:{id:v.id},data:{providerJobId:remote}});
              return true;
            }
            const secure = parse(job?.secureState);
            await tx.mcpGenerationVariant.update({
              where: { id: v.id },
              data: {
                providerJobId: remote,
                state: "running",
                errorCode: null,
              },
            });
            await tx.job.update({
              where: { id: v.jobId },
              data: {
                runpodJobId: remote,
                status: "queued",
                secureState: JSON.stringify({
                  ...secure,
                  phase: "runpod_queued",
                  activeAttempt: {
                    ...secure.activeAttempt,
                    runpodJobId: remote,
                  },
                }),
              },
            });
            return false;
          });
          if (lateStop) {
            try { await providerAdapter.cancel({modelId:d.modelId,runpodJobId:remote}); } catch { /* Keep uncertain evidence; never resubmit. */ }
            throw Object.assign(Error("Job was stopped locally before the receipt arrived."),{code:"LOCAL_SUBMISSION_STOPPED"});
          }
        },
      });
      if (!response.ok) {
        if (boundaryPolicyFailure) throw boundaryPolicyFailure;
        const body = await response.json().catch(() => ({}));
        if (body.code === "PROVIDER_REJECTED")
          fail("PROVIDER_REJECTED", "Provider rejected the request.");
        throw Error("Submission failed");
      }
    });
  } catch (error: any) {
    const current = await prisma.mcpGenerationVariant.findFirst({
      where: { id: v.id },
    });
    if (!current || ["abandoned", "cancelled"].includes(current.state)) return;
    if (current.providerJobId) {
      await prisma.job.updateMany({
        where: { id: v.jobId },
        data: { runpodJobId: current.providerJobId, status: "queued" },
      });
      return;
    }
    const unknown = !!current.boundaryAt && error?.code !== "PROVIDER_REJECTED";
    const cancelled = error?.code === "CANCELLED";
    const code = unknown
      ? "SUBMISSION_UNKNOWN"
      : cancelled
        ? null
        : [
              "PLAN_STALE",
              "MODEL_NOT_CONFIGURED",
              "MODEL_UNAVAILABLE",
              "MODEL_POLICY_UNAVAILABLE",
              "WORKSPACE_UNAVAILABLE",
              "PROVIDER_REJECTED",
            ].includes(error?.code)
          ? error.code
          : "PREPARATION_FAILED";
    await prisma.mcpGenerationVariant.update({
      where: { id: v.id },
      data: {
        state: unknown
          ? "submission_unknown"
          : cancelled
            ? "cancelled"
            : "failed",
        errorCode: code,
        leaseUntil: null,
      },
    });
    await prisma.job.updateMany({
      where: { id: v.jobId },
      data: {
        status: unknown ? "submission_unknown" : "failed",
        error: cancelled ? "cancelled" : code,
      },
    });
  } finally {
    if (heartbeat) clearInterval(heartbeat);
  }
}
export async function processMcpWorkspace(workspaceId: string) {
  return workspaceContext.run(
    { kind: "workspace", workspaceId, userId: "user-with-settings" },
    async () => {
      const ws = await prisma.workspace.findUnique({
        where: { id: workspaceId },
      });
      if (!ws || ws.lifecycle !== "active") return;
      await prisma.mcpRateLimit.deleteMany({
        where: {
          workspaceId,
          window: { lt: Math.floor(Date.now() / 60000) - 3 },
        },
      });
      await reconcile(workspaceId);
      if (process.env.ENGUI_MCP_ENABLED !== "1") return;
      const v = await claim(workspaceId);
      if (v) await dispatch(v);
    },
  );
}
export async function processMcpOnce() {
  // Discovery selects identifiers only; every content operation runs in its own scope.
  const spaces = await prisma.workspace.findMany({
    where: { lifecycle: "active", userId: "user-with-settings" },
    select: { id: true },
  });
  for (const ws of spaces) await processMcpWorkspace(ws.id);
}
const shared = globalThis as typeof globalThis & {
  enguiMcpWorker?: ReturnType<typeof setInterval>;
  enguiMcpWorkerBusy?: boolean;
};
export function startMcpWorker() {
  if (process.env.ENGUI_ISOLATED_VALIDATION === "1" || shared.enguiMcpWorker)
    return;
  const tick = async () => {
    if (shared.enguiMcpWorkerBusy) return;
    shared.enguiMcpWorkerBusy = true;
    try {
      await processMcpOnce();
    } catch {
      console.error("MCP worker cycle failed; no automatic submission retry.");
    } finally {
      shared.enguiMcpWorkerBusy = false;
    }
  };
  shared.enguiMcpWorker = setInterval(() => void tick(), 3000);
  shared.enguiMcpWorker.unref?.();
  void tick();
}
