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
 runpod: { apiKey: "fixture", fieldEncKeyB64: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=", endpoints: { wan22: remote.endpoint, ltx25: remote.endpoint } },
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
 configured.enabledModels.push("wan22", "ltx25"); policy = JSON.stringify(configured);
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

it("discovers separate LTX tool without changing WAN and requires generate scope", async () => {
 const f=await fixture(), read=await fixture(["read"]);
 expect((await f.client.listTools()).tools.some(t=>t.name==="engui_prepare_ltx25_video")).toBe(true);
 expect((await read.client.listTools()).tools.some(t=>t.name==="engui_prepare_ltx25_video")).toBe(false);
 expect((await f.call("engui_list_models")).models.find((m:any)=>m.id==="ltx25")).toMatchObject({available:true,modes:["text_to_video","image_to_video"],video:{audio:true,prepareTool:"engui_prepare_ltx25_video"}});
});
it.each([false,true])("submits protected LTX video through real shared path with source=%s",async withSource=>{
 const f=await fixture(),a=withSource?await f.asset():null;
 const args={prompt:"A blue cube moves on a plain table. No music.",seed:42,requestKey:randomUUID(),...(a?{source:a.ref}:{})};
 const p=await f.call("engui_prepare_ltx25_video",args);
 expect(await f.call("engui_prepare_ltx25_video",args)).toEqual(p);
 expect(p.snapshot.draft.modelId).toBe("ltx25");expect(p.snapshot.gallerySavePolicy).toBe("on_selection");
 expect(p.snapshot.variants[0].settings).toEqual({width:768,height:512,seed:42,length:121,frame_rate:24});
 const b=await f.start(p);await processMcpWorkspace(f.ws.id);
 expect(remote.submit).toHaveBeenCalledOnce();
 const [input,modelId]=remote.submit.mock.calls[0];expect(modelId).toBe("ltx25");expect(input.prompt).toBeUndefined();
 const actual=await vi.importActual<typeof import("@/lib/runpodService")>("@/lib/runpodService");
 const payload=(new actual.default("fixture","fixture",60,Buffer.alloc(32).toString("base64")) as any).createPayload(modelId,input);
 expect(Object.keys(payload.input).sort()).toEqual(["_secure","media_inputs","transport_request"].sort());
 expect(payload.input.media_inputs).toHaveLength(withSource?1:0);
 const decrypted=decryptStructuredEnvelope<any>(Buffer.alloc(32),payload.input._secure,payload.input._secure.binding);
 expect(decrypted).toEqual({prompt:args.prompt,generation:p.snapshot.variants[0].settings});
 expect((await f.call("engui_get_batch",{batchId:b.batchId})).state).toBe("provider_queued");
 if(process.env.LTX25_WORKER_PATH){
  const program=`import sys,json,base64
from handler import process
d=json.load(sys.stdin)
class Store:
 def read(self,k):return base64.b64decode(d['objects'][k])
 def write(self,k,v):self.result=v
def engine(prompt,settings,source,output):
 assert bool(source)==d['source']
 output.write_bytes(bytes(4)+b'ftypisom'+bytes(32))
s=Store()
o=process({'input':d['input']},engine,s,bytes(32))
print(json.dumps({'output':o,'bytes':base64.b64encode(s.result).decode()}))`;
  const python=spawnSync("python3",["-c",program],{env:{...process.env,PYTHONPATH:process.env.LTX25_WORKER_PATH},input:JSON.stringify({input:payload.input,source:withSource,objects:Object.fromEntries([...remote.objects].map(([k,v])=>[k,v.toString("base64")]))}),encoding:"utf8",timeout:15000});
  expect(python.status,python.stderr).toBe(0);const out=JSON.parse(python.stdout),media=out.output.transport_result.result_media;
  const {decryptMediaCiphertext}=await import("@/lib/secureTransport");
  const bytes=decryptMediaCiphertext(Buffer.alloc(32),media.envelope,{...input._secure.binding,direction:"endpoint_to_engui",role:"result",kind:"video"},Buffer.from(out.bytes,"base64"));
  expect(bytes.subarray(4,8).toString()).toBe("ftyp");
 }
});
it.each([{width:720},{width:1280,height:1280},{length:128},{length:265},{frame_rate:16},{steps:8},{negativePrompt:"bad"},{addPrompt:true},{prompt:" "}])("rejects invalid LTX configuration before provider %j",async extra=>{
 const f=await fixture();await expect(f.call("engui_prepare_ltx25_video",{prompt:"Synthetic cube",requestKey:randomUUID(),...extra})).rejects.toThrow();expect(remote.submit).not.toHaveBeenCalled();
});
it("preserves source orientation, stale-source fences and owner policy",async()=>{
 const f=await fixture(),a=await f.asset();
 await expect(f.call("engui_prepare_ltx25_video",{source:a.ref,prompt:"Move",width:512,height:768,requestKey:randomUUID()})).rejects.toMatchObject({code:"INVALID_ARGUMENT"});
 const p=await f.call("engui_prepare_ltx25_video",{source:a.ref,prompt:"Move",requestKey:randomUUID()});
 await scope(f.ws.id,()=>prisma.galleryAsset.update({where:{id:a.row.id},data:{trashed:true}}));
 await expect(f.start(p)).rejects.toThrow();expect(remote.submit).not.toHaveBeenCalled();
 const p2=await f.call("engui_prepare_ltx25_video",{prompt:"Move",requestKey:randomUUID()});await f.start(p2);
 const disabled=JSON.parse(policy);disabled.enabledModels=disabled.enabledModels.filter((m:string)=>m!=="ltx25");await fs.writeFile(process.env.ENGUI_MCP_POLICY_PATH!,JSON.stringify(disabled));
 await processMcpWorkspace(f.ws.id);expect(remote.submit).not.toHaveBeenCalled();
});

it('freezes two baked adapters and sends their weights only in the authenticated generation payload', async()=>{
 const f=await fixture(),a=await f.asset();
 const loras=[{id:'dr34ml4y-lt3x-v3',weight:0.7},{id:'synthp',weight:0.5}];
 const catalog=(await f.call('engui_list_models')).models.find((m:any)=>m.id==='ltx25');
 expect(catalog.maxLoras).toBe(2);expect(catalog.loras.map((l:any)=>l.id)).toEqual(loras.map(l=>l.id));
 const args={source:a.ref,prompt:'A blue cube moves. No music.',seed:42,loras,requestKey:randomUUID()};
 const p=await f.call('engui_prepare_ltx25_video',args);
 expect(p.snapshot.draft.loras).toEqual(loras);expect(p.snapshot.variants[0].settings.loras).toEqual(loras);
 expect(await f.call('engui_prepare_ltx25_video',args)).toEqual(p);
 await expect(f.call('engui_prepare_ltx25_video',{...args,loras:[]})).rejects.toMatchObject({code:'IDEMPOTENCY_CONFLICT'});
 await f.start(p);await processMcpWorkspace(f.ws.id);
 expect(remote.submit).toHaveBeenCalledOnce();
 const [input,modelId]=remote.submit.mock.calls[0];
 const actual=await vi.importActual<typeof import('@/lib/runpodService')>('@/lib/runpodService');
 const payload=(new actual.default('fixture','fixture',60,Buffer.alloc(32).toString('base64')) as any).createPayload(modelId,input);
 expect(Object.keys(payload.input).sort()).toEqual(['_secure','media_inputs','transport_request'].sort());
 const decrypted=decryptStructuredEnvelope<any>(Buffer.alloc(32),payload.input._secure,payload.input._secure.binding);
 expect(decrypted.generation.loras).toEqual(loras);
 const job=await scope(f.ws.id,()=>prisma.job.findFirstOrThrow({where:{id:input._secure.binding.job_id,workspaceId:f.ws.id}}));
 expect(JSON.parse(job.options!)).toMatchObject({ltxLora1:loras[0].id,ltxLoraWeight1:0.7,ltxLora2:'synthp',ltxLoraWeight2:0.5});
});
it.each([[{id:'wrong-model',weight:1}],[{id:'synthp',weight:1},{id:'synthp',weight:1}],[{id:'synthp',weight:11}]].map(loras => [loras] as const))('rejects invalid baked selection without provider activity: %j',async loras=>{
 const f=await fixture();await expect(f.call('engui_prepare_ltx25_video',{prompt:'A cube moves',loras,requestKey:randomUUID()})).rejects.toThrow();expect(remote.submit).not.toHaveBeenCalled();
});
