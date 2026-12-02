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
 runpod: { apiKey: "fixture", fieldEncKeyB64: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=", endpoints: { wan22: remote.endpoint } },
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
import { processMcpWorkspace } from "@/lib/mcp/worker";
import { decryptStructuredEnvelope } from "@/lib/secureTransport";
const scope = <T>(id: string, work: () => T) => workspaceContext.run({ kind: "workspace", workspaceId: id }, work);
const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const clients: Client[] = [], dirs: string[] = [];
let imageBytes: Buffer, videoBytes: Buffer, policy: string;
vi.setConfig({ testTimeout: 20000 });
beforeAll(async () => {
 if (!process.env.ENGUI_DATABASE_URL?.includes("mcp-test")) throw Error("Isolated database required");
 process.env.ENGUI_MCP_ENABLED = "1"; process.env.ENGUI_MCP_PREPARE_PER_MINUTE = "120";
 const configured = JSON.parse(await fs.readFile(process.env.ENGUI_MCP_POLICY_PATH!, "utf8"));
 configured.enabledModels.push("wan22"); policy = JSON.stringify(configured);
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
  const row = await scope(ws.id, () => prisma.galleryAsset.create({ data: { workspaceId: ws.id, type, bucket: "draft", contentHash: hash(bytes), originalUrl: url, generationSnapshot: JSON.stringify({prompt:"Historical {a|b}",resolvedPrompt:"Frozen source photo",modelId:"krea2-turbo"}) } }));
  return { ref: { kind: "gallery_asset", assetId: row.id }, row, file, bytes };
 };
 const plan = (source: any, extra: any = {}) => call("engui_prepare_video", { source, prompt: "Camera moves", width: 768, height: 512, seed: 42, requestKey: randomUUID(), ...extra });
 const start = (p: any, key = randomUUID()) => call("engui_start_generation", { planId: p.planId, planDigest: p.planDigest, requestKey: key });
 return { ws, client, call, asset, plan, start, credential };
}
it("discovers video generation and addPrompt only for generate-scoped clients", async () => {
 const f=await fixture(), read=await fixture(["read"]);
 expect((await f.client.listTools()).tools.find(t=>t.name==="engui_prepare_video")?.inputSchema.properties).toHaveProperty("addPrompt");
 expect((await read.client.listTools()).tools.some(t=>t.name==="engui_prepare_video")).toBe(false);
 expect((await f.call("engui_list_models")).models.find((m:any)=>m.id==="wan22")).toMatchObject({available:true,maxReferences:1,video:{prepareTool:"engui_prepare_video",addPrompt:true}});
 expect((await f.call("engui_get_prompt_guide")).markdown).toContain("addPrompt defaults false");
});
it.each([false,true])("freezes source and dispatches correct prompt once (addPrompt=%s)", async addPrompt => {
 const f=await fixture(),a=await f.asset(),key=randomUUID();
 const p=await f.plan(a.ref,{addPrompt,requestKey:key});
 const expected=addPrompt ? "Frozen source photo\n\nCamera moves" : "Camera moves";
 expect(p.snapshot.variants[0].prompt).toBe(expected);
 expect(await f.plan(a.ref,{addPrompt,requestKey:key})).toEqual(p);
 expect(remote.submit).not.toHaveBeenCalled();
 await expect(f.plan(a.ref,{addPrompt:!addPrompt,requestKey:key})).rejects.toMatchObject({code:"IDEMPOTENCY_CONFLICT"});
 const b=await f.start(p); await processMcpWorkspace(f.ws.id);
 expect(remote.submit).toHaveBeenCalledOnce();
 const [input,modelId,opts]=remote.submit.mock.calls[0];
 expect(modelId).toBe("wan22");expect(opts).toEqual({noRetry:true});expect(input.prompt).toBeUndefined();
 const actual=await vi.importActual<typeof import("@/lib/runpodService")>("@/lib/runpodService");
 const payload=(new actual.default("fixture","fixture",60,Buffer.alloc(32).toString("base64")) as any).createPayload(modelId,input);
 const decrypted=decryptStructuredEnvelope<any>(Buffer.alloc(32),payload.input._secure,payload.input._secure.binding);
 expect(decrypted.prompt).toBe(expected);
 const job=await scope(f.ws.id,()=>prisma.job.findFirst({where:{id:b.variants[0].jobId}}));
 expect(job?.type).toBe("video");expect(JSON.parse(job!.options!)).toMatchObject({addPrompt,inputVideoPrompt:"Camera moves",resolvedVideoPrompt:expected});
 await f.start(p);await processMcpWorkspace(f.ws.id);expect(remote.submit).toHaveBeenCalledOnce();
 expect((await f.call("engui_get_batch",{batchId:b.batchId})).state).toBe("provider_queued");
});
it("preserves completed videos in Draft and downloads original bytes", async()=>{
 const f=await fixture(),a=await f.asset(),p=await f.plan(a.ref,{addPrompt:true}),b=await f.start(p);
 await processMcpWorkspace(f.ws.id);
 const output=await f.asset("video");
 await scope(f.ws.id,()=>prisma.job.update({where:{id:b.variants[0].jobId},data:{status:"completed",resultUrl:output.row.originalUrl}}));
 await processMcpWorkspace(f.ws.id);
 const status=await f.call("engui_get_batch",{batchId:b.batchId});
 expect(status.variants[0]).toMatchObject({state:"succeeded",preservationState:"saved",gallery:{bucket:"draft"}});
 const artifact=await f.call("engui_download_artifact",{source:status.variants[0].source});
 const response=await handleArtifactRequest(new Request(artifact.downloadUrl),new URL(artifact.downloadUrl).pathname.split("/").at(-1)!);
 expect(Buffer.from(await response.arrayBuffer()).equals(videoBytes)).toBe(true);
 await processMcpWorkspace(f.ws.id);
 expect(await scope(f.ws.id,()=>prisma.galleryAsset.count({where:{sourceJobId:b.variants[0].jobId}}))).toBe(1);
});
it("rejects missing prompt, wrong orientation and foreign source without inference", async()=>{
 const f=await fixture(),other=await fixture(),a=await f.asset();
 await expect(other.plan(a.ref,{addPrompt:true})).rejects.toMatchObject({code:"NOT_FOUND"});
 await expect(f.plan(a.ref,{width:512,height:768})).rejects.toMatchObject({code:"INVALID_ARGUMENT"});
 await scope(f.ws.id,()=>prisma.galleryAsset.update({where:{id:a.row.id},data:{generationSnapshot:null}}));
 await expect(f.plan(a.ref,{addPrompt:true})).rejects.toMatchObject({code:"SOURCE_PROMPT_UNAVAILABLE"});
 expect((await f.plan(a.ref)).snapshot.variants[0].prompt).toBe("Camera moves");
 expect(remote.submit).not.toHaveBeenCalled();
});
it("invalidates changed source prompt and enforces owner policy at dispatch",async()=>{
 const f=await fixture(),a=await f.asset(),p=await f.plan(a.ref,{addPrompt:true});
 await scope(f.ws.id,()=>prisma.galleryAsset.update({where:{id:a.row.id},data:{generationSnapshot:JSON.stringify({prompt:"Changed"})}}));
 await expect(f.start(p)).rejects.toMatchObject({code:"PLAN_STALE"});
 const p2=await f.plan(a.ref,{addPrompt:true}),b=await f.start(p2);
 const disabled=JSON.parse(policy);disabled.enabledModels=disabled.enabledModels.filter((m:string)=>m!=="wan22");
 await fs.writeFile(process.env.ENGUI_MCP_POLICY_PATH!,JSON.stringify(disabled));
 await processMcpWorkspace(f.ws.id);expect(remote.submit).not.toHaveBeenCalled();
 expect((await f.call("engui_get_batch",{batchId:b.batchId})).variants[0].errorCode).toBe("MODEL_UNAVAILABLE");
});
it("supports completed image jobs and freezes historical braces",async()=>{
 const f=await fixture(),a=await f.asset();
 const job=await scope(f.ws.id,()=>prisma.job.create({data:{workspaceId:f.ws.id,userId:"user-with-settings",type:"image",modelId:"krea2-turbo",status:"completed",prompt:"Original",resultUrl:a.row.originalUrl,options:JSON.stringify({resolvedPrompt:"Literal {red|blue}"})}}));
 const p=await f.plan({kind:"job_output",jobId:job.id,outputId:"output-1"},{addPrompt:true,prompt:""});
 expect(p.snapshot.variants[0].prompt).toBe("Literal {red|blue}");
});
