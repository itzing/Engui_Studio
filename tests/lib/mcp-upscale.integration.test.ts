import { installMcpTestPolicy } from "../helpers/mcp-operator-policy";
installMcpTestPolicy();
import { beforeAll, beforeEach, afterAll, it, expect, vi } from "vitest";
import { randomUUID, createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const remote = vi.hoisted(() => ({ submit: vi.fn(), endpoint: "fixture-upscale", routed: [] as string[], objects: new Map<string, Buffer>() }));
vi.mock("@/lib/runpodService", () => ({ default: class {
 constructor(_key: string, endpoint: string) { remote.routed.push(endpoint); }
 submitJob(...args: any[]) { return remote.submit(...args); }
} }));
vi.mock("@/lib/s3Service", () => ({ default: class { async uploadFile(data: Buffer, file: string, mime: string, dir: string) {
 if (mime !== "application/octet-stream") throw Error("Plaintext upload forbidden");
 remote.objects.set(dir + "/" + file, Buffer.from(data)); return { filePath: "/runpod-volume/" + dir + "/" + file };
} } }));
vi.mock("@/lib/settingsService", () => ({ default: class { async getSettings() { return { settings: {
 runpod: { apiKey: "fixture", fieldEncKeyB64: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=", endpoints: { upscale: remote.endpoint } },
 s3: { endpointUrl: "https://fixture.invalid", accessKeyId: "fixture", secretAccessKey: "fixture", bucketName: "fixture" },
} }; } } }));
vi.mock("@/lib/runpodSupervisor", () => ({ startRunPodSupervisor: vi.fn() }));
vi.mock("@/lib/galleryEnrichment", () => ({ queueGalleryEnrichment: vi.fn() }));
vi.mock("@/lib/galleryDerivatives", () => ({ queueGalleryDerivatives: vi.fn() }));
import { prisma } from "@/lib/prisma";
import { workspaceContext } from "@/lib/workspaces/context";
import { provisionCredential } from "@/lib/mcp/auth";
import { handleMcpRequest } from "@/lib/mcp/server";
import { handleArtifactRequest } from "@/lib/mcp/artifacts";
import { processMcpWorkspace, providerAdapter } from "@/lib/mcp/worker";
import { decryptMediaCiphertext, decryptStructuredEnvelope } from "@/lib/secureTransport";
import { maybeAutoSaveUpscaleResult } from "@/lib/upscaleAutoSave";
const scope = <T>(id: string, work: () => T) => workspaceContext.run({ kind: "workspace", workspaceId: id }, work);
const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const clients: Client[] = [], dirs: string[] = [];
let imageBytes: Buffer, videoBytes: Buffer, policy: string;
vi.setConfig({ testTimeout: 20000 });
beforeAll(async () => {
 if (!process.env.ENGUI_DATABASE_URL?.includes("mcp-test")) throw Error("Isolated database required");
 process.env.ENGUI_MCP_ENABLED = "1"; process.env.ENGUI_MCP_PREPARE_PER_MINUTE = "120";
 policy = await fs.readFile(process.env.ENGUI_MCP_POLICY_PATH!, "utf8");
 imageBytes = await sharp({ create: { width: 128, height: 96, channels: 3, background: "red" } }).png().toBuffer();
 const video = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=128x96:r=2:d=1", "-c:v", "libx264", "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "pipe:1"], { timeout: 10000 });
 expect(video.status, video.stderr.toString()).toBe(0); videoBytes = video.stdout;
});
beforeEach(async () => {
 await fs.writeFile(process.env.ENGUI_MCP_POLICY_PATH!, policy);
 remote.submit.mockReset().mockResolvedValue("fixture-provider"); remote.objects.clear(); remote.routed = []; remote.endpoint = "fixture-upscale";
 vi.stubGlobal("fetch", vi.fn(async () => { throw Error("External network forbidden"); }));
});
afterAll(async () => { await Promise.all(clients.map(c => c.close())); await prisma.$disconnect(); for (const dir of dirs) await fs.rm(dir, { recursive: true, force: true }); vi.unstubAllGlobals(); });
async function fixture(scopes = ["read", "generate", "curate", "cancel"]) {
 const ws = await prisma.workspace.create({ data: { id: randomUUID(), userId: "user-with-settings", name: "upscale-test-" + randomUUID() } });
 const dirname = path.join(process.cwd(), "public/generations/upscale-tests-" + ws.id); dirs.push(dirname); await fs.mkdir(dirname, { recursive: true });
 const credential = await provisionCredential(ws.id, scopes, 1);
 const client = new Client({ name: "upscale-test", version: "1" }); clients.push(client);
 await client.connect(new StreamableHTTPClientTransport(new URL("http://localhost/api/mcp"), { requestInit: { headers: { Authorization: "Bearer " + credential.token, "X-Workspace-Id": ws.id } }, fetch: async (i: any, n: any) => handleMcpRequest(new Request(i, n)) }));
 const call = async (name: string, args: any = {}) => { const r = await client.callTool({ name, arguments: args }); if (r.isError) throw Object.assign(Error((r.content as any)[0].text), JSON.parse((r.content as any)[0].text)); return (r.structuredContent as any).result; };
 const asset = async (type = "image", bytes = type === "image" ? imageBytes : videoBytes) => {
  const url = "/generations/upscale-tests-" + ws.id + "/" + randomUUID() + (type === "image" ? ".png" : ".mp4");
  const file = path.join(process.cwd(), "public", url); await fs.writeFile(file, bytes);
  const row = await scope(ws.id, () => prisma.galleryAsset.create({ data: { workspaceId: ws.id, type, bucket: "draft", contentHash: hash(bytes), originalUrl: url } }));
  return { ref: { kind: "gallery_asset", assetId: row.id }, row, file, bytes };
 };
 const plan = (source: any, extra: any = {}) => call("engui_prepare_upscale", { source, requestKey: randomUUID(), ...extra });
 const start = (p: any, key = randomUUID()) => call("engui_start_generation", { planId: p.planId, planDigest: p.planDigest, requestKey: key });
 return { ws, client, call, asset, plan, start, credential };
}
it("discovers image/video capabilities, documents workflow and requires generate scope", async () => {
 const f = await fixture(), read = await fixture(["read"]);
 expect((await f.client.listTools()).tools.some(t => t.name === "engui_prepare_upscale")).toBe(true);
 expect((await read.client.listTools()).tools.some(t => t.name === "engui_prepare_upscale")).toBe(false);
 const models = (await f.call("engui_list_models")).models.filter((m: any) => m.upscale);
 expect(models).toHaveLength(2); for (const m of models) expect(m).toMatchObject({ configured: true, available: true, maxLoras: 0, maxReferences: 1, upscale: { prepareTool: "engui_prepare_upscale" } });
 expect((await f.call("engui_get_prompt_guide")).markdown).toContain("frameInterpolation:true");
 const img = await f.asset(), video = await f.asset("video");
 expect((await f.call("engui_search_gallery")).items.map((a: any) => a.id)).toEqual([img.row.id]);
 expect((await f.call("engui_search_gallery", { mediaType: "video" })).items.map((a: any) => a.id)).toEqual([video.row.id]);
 expect(remote.submit).not.toHaveBeenCalled();
});
it("freezes source and one seedless variant without inference; receipts reject different intent", async () => {
 const f = await fixture(), a = await f.asset(), key = randomUUID(), p = await f.plan(a.ref, { requestKey: key });
 expect(p.snapshot).toMatchObject({ operation: "upscale", source: { sha256: hash(a.bytes), width: 128, height: 96 }, draft: { modelId: "upscale" } });
 expect(p.snapshot.variants).toHaveLength(1); expect(p.snapshot.variants[0].seed).toBeNull();
 expect(await f.plan(a.ref, { requestKey: key })).toEqual(p);
 await expect(f.plan(a.ref, { requestKey: key, frameInterpolation: true })).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
 expect(await scope(f.ws.id, () => prisma.job.count({ where: { workspaceId: f.ws.id } }))).toBe(0); expect(remote.submit).not.toHaveBeenCalled();
});
it.each([{}, { frameInterpolation: true }, { video: true }, { video: true, frameInterpolation: true }])("dispatches exact encrypted media and provider task %j", async args => {
 const f = await fixture(), a = await f.asset(args.video ? "video" : "image");
 if (!args.video && args.frameInterpolation) { await expect(f.plan(a.ref, { frameInterpolation: true })).rejects.toMatchObject({ code: "INVALID_ARGUMENT" }); return; }
 const p = await f.plan(a.ref, { frameInterpolation: !!args.frameInterpolation }), key = randomUUID(), b = await f.start(p, key);
 await processMcpWorkspace(f.ws.id); expect(remote.submit).toHaveBeenCalledOnce();
 const [input, modelId, opts] = remote.submit.mock.calls[0]; expect(opts).toEqual({ noRetry: true });
 expect(modelId).toBe(args.video ? "video-upscale" : "upscale"); expect(remote.routed).toEqual(["fixture-upscale"]);
 expect(input.task_type).toBe(args.frameInterpolation ? "upscale_and_interpolation" : "upscale");
 expect(input.image_path).toBeUndefined(); expect(input.video_path).toBeUndefined(); expect(input.seed).toBeUndefined();
 const media = input.media_inputs[0]; expect(media.role).toBe(args.video ? "source_video" : "source_image");
 const cipher = remote.objects.get(media.storage_path.replace("/runpod-volume/", ""))!;
 expect(decryptMediaCiphertext(Buffer.alloc(32), media.envelope, media.envelope.binding, cipher).equals(a.bytes)).toBe(true);
 // Exercise the real RunPod payload formatter, not only the submission mock.
 const actual = await vi.importActual<typeof import("@/lib/runpodService")>("@/lib/runpodService");
 const payload = (new actual.default("fixture", "fixture", 60, Buffer.alloc(32).toString("base64")) as any).createPayload(modelId, input);
 expect(payload.input).toMatchObject({ task_type: input.task_type, media_inputs: input.media_inputs, transport_request: input.transport_request });
 expect((await f.start(p, key)).batchId).toBe(b.batchId); expect((await f.start(p)).batchId).toBe(b.batchId);
 await processMcpWorkspace(f.ws.id); expect(remote.submit).toHaveBeenCalledOnce();
 expect((await f.call("engui_get_batch", { batchId: b.batchId }))).toMatchObject({ state: "provider_queued", variants: [{ seed: null }] });
});
it("freezes advanced image controls and sends authenticated options to the actual formatter", async () => {
 const f=await fixture(), a=await f.asset();
 const options={resize:{shortSide:256},seedVR:{seed:123,colorCorrection:"wavelet",inputNoise:0.01},output:{imageFormat:"webp",imageQuality:90}};
 const p=await f.plan(a.ref,{options}), key=randomUUID();
 expect(p.snapshot.controls.effective.seedVR).toMatchObject({seed:123,colorCorrection:"wavelet",inputNoise:0.01});
 expect(p.snapshot.controls.output).toMatchObject({width:340,height:256,format:"webp"});
 const b=await f.start(p,key);await processMcpWorkspace(f.ws.id);
 expect(remote.submit).toHaveBeenCalledOnce();
 const [input,modelId]=remote.submit.mock.calls[0];
 const actual=await vi.importActual<typeof import("@/lib/runpodService")>("@/lib/runpodService");
 const payload=(new actual.default("fixture","fixture",60,Buffer.alloc(32).toString("base64")) as any).createPayload(modelId,input);
 expect(payload.input.upscale_options).toBeUndefined();
 const decrypted=decryptStructuredEnvelope<any>(Buffer.alloc(32),payload.input._secure,payload.input._secure.binding);
 expect(decrypted.upscale_options).toEqual({version:1,mode:"upscale",...options});
 expect((await f.start(p,key)).batchId).toBe(b.batchId);
 await processMcpWorkspace(f.ws.id);expect(remote.submit).toHaveBeenCalledOnce();
 const result=await sharp(imageBytes).resize(340,256).webp({quality:90}).toBuffer();
 const output=await f.asset("image",result);
 const job=await scope(f.ws.id,()=>prisma.job.update({where:{id:b.variants[0].jobId},data:{status:"completed",resultUrl:output.row.originalUrl}}));
 await scope(f.ws.id,()=>maybeAutoSaveUpscaleResult(job));await processMcpWorkspace(f.ws.id);
 expect((await f.call("engui_get_batch",{batchId:b.batchId})).variants[0].state).toBe("succeeded");
});
it("rejects invalid advanced controls without creating a paid job",async()=>{
 const f=await fixture(),a=await f.asset();
 for(const options of [{resize:{scale:2,shortSide:256}},{seedVR:{batchSize:5}},{mode:"interpolate"},{output:{imageQuality:90}}])
  await expect(f.plan(a.ref,{options})).rejects.toMatchObject({code:"INVALID_ARGUMENT"});
 expect(remote.submit).not.toHaveBeenCalled();
});
it.each(["image", "video"])("preserves %s in Upscale once, downloads original and respects Trash", async type => {
 const f = await fixture(), a = await f.asset(type), p = await f.plan(a.ref), b = await f.start(p);
 await processMcpWorkspace(f.ws.id);
 const job = await scope(f.ws.id, () => prisma.job.update({ where: { id: b.variants[0].jobId }, data: { status: "completed", resultUrl: a.row.originalUrl } }));
 await scope(f.ws.id, () => maybeAutoSaveUpscaleResult(job));
 await processMcpWorkspace(f.ws.id);
 const status = await f.call("engui_get_batch", { batchId: b.batchId }), source = status.variants[0].source;
 expect(status.variants[0]).toMatchObject({ state: "succeeded", preservationState: "saved", gallery: { bucket: "upscale" } });
 const out = await f.call("engui_download_artifact", { source });
 const response = await handleArtifactRequest(new Request(out.downloadUrl), new URL(out.downloadUrl).pathname.split("/").at(-1)!);
 expect(Buffer.from(await response.arrayBuffer()).equals(a.bytes)).toBe(true);
 await scope(f.ws.id, () => prisma.galleryAsset.update({ where: { id: source.assetId }, data: { trashed: true } }));
 await scope(f.ws.id, () => maybeAutoSaveUpscaleResult(job)); await processMcpWorkspace(f.ws.id);
 expect(await scope(f.ws.id, () => prisma.galleryAsset.count({ where: { sourceJobId: job.id } }))).toBe(1);
 expect((await f.call("engui_get_batch", { batchId: b.batchId })).variants[0].gallery.status).toBe("trash");
});
it("accepts completed video Job output and rejects foreign, incomplete, malformed and trashed sources", async () => {
 const f = await fixture(), other = await fixture(), a = await f.asset("video"), foreign = await other.asset();
 await expect(f.plan(foreign.ref)).rejects.toMatchObject({ code: "NOT_FOUND" });
 const invalid = await f.asset("video", Buffer.from("not video")); await expect(f.plan(invalid.ref)).rejects.toMatchObject({ code: "MEDIA_UNAVAILABLE" });
 const job = await scope(f.ws.id, () => prisma.job.create({ data: { id: randomUUID(), workspaceId: f.ws.id, userId: "user-with-settings", type: "video", modelId: "wan22", status: "completed", resultUrl: a.row.originalUrl } }));
 const source = { kind: "job_output", jobId: job.id, outputId: "output-1" };
 expect((await f.plan(source)).snapshot.draft.modelId).toBe("video-upscale");
 await scope(f.ws.id, () => prisma.job.update({ where: { id: job.id }, data: { status: "processing" } }));
 await expect(f.plan(source)).rejects.toMatchObject({ code: "NOT_FOUND" });
 await scope(f.ws.id, () => prisma.galleryAsset.update({ where: { id: a.row.id }, data: { trashed: true } }));
 await expect(f.plan(a.ref)).rejects.toMatchObject({ code: "NOT_FOUND" }); expect(remote.submit).not.toHaveBeenCalled();
});
it.each(["bytes", "endpoint", "trash", "policy"])("fences a prepared plan after %s changes", async change => {
 const f = await fixture(), a = await f.asset(), p = await f.plan(a.ref);
 if (change === "bytes") await fs.writeFile(a.file, Buffer.from("changed"));
 if (change === "endpoint") remote.endpoint = "different";
 if (change === "trash") await scope(f.ws.id, () => prisma.galleryAsset.update({ where: { id: a.row.id }, data: { trashed: true } }));
 if (change === "policy") await fs.writeFile(process.env.ENGUI_MCP_POLICY_PATH!, '{"enabledModels":[]}');
 await expect(f.start(p)).rejects.toThrow(); expect(remote.submit).not.toHaveBeenCalled();
});
it("checks policy again at the final provider boundary", async () => {
 const f = await fixture(), a = await f.asset(), p = await f.plan(a.ref), b = await f.start(p), submit = providerAdapter.submit;
 const spy = vi.spyOn(providerAdapter, "submit").mockImplementationOnce((form, options) => submit(form, { ...options, beforeProviderSubmit: async evidence => {
  await fs.writeFile(process.env.ENGUI_MCP_POLICY_PATH!, '{"enabledModels":[]}'); await options.beforeProviderSubmit(evidence);
 } }));
 try { await processMcpWorkspace(f.ws.id); } finally { spy.mockRestore(); }
 expect(remote.submit).not.toHaveBeenCalled(); expect((await f.call("engui_get_batch", { batchId: b.batchId })).variants[0].errorCode).toBe("MODEL_UNAVAILABLE");
});
it("cancels queued upscale locally without submission", async () => {
 const f = await fixture(), a = await f.asset(), b = await f.start(await f.plan(a.ref));
 await f.call("engui_cancel_batch", { batchId: b.batchId, requestKey: randomUUID() }); await processMcpWorkspace(f.ws.id);
 expect((await f.call("engui_get_batch", { batchId: b.batchId })).isTerminal).toBe(true); expect(remote.submit).not.toHaveBeenCalled();
});
it("does not resubmit when provider acceptance is unknown", async () => {
 const f = await fixture(), a = await f.asset(), p = await f.plan(a.ref), key = randomUUID(), b = await f.start(p, key);
 remote.submit.mockRejectedValueOnce(Error("connection lost")); await processMcpWorkspace(f.ws.id);
 await f.start(p, key); await processMcpWorkspace(f.ws.id);
 expect(remote.submit).toHaveBeenCalledOnce(); expect((await f.call("engui_get_batch", { batchId: b.batchId })).variants[0].phase).toBe("submission_unknown");
});
it.each([{ scale: 4 }, { prompt: "change face" }, { source: { url: "https://example.invalid/video.mp4" } }, { modelId: "upscale" }])("rejects unsupported input %j", async extra => {
 const f = await fixture(), a = await f.asset(); await expect(f.plan(a.ref, extra)).rejects.toThrow(); expect(remote.submit).not.toHaveBeenCalled();
});
