import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolveUpscaleControls, upscaleOptions, upscaleControlCapabilities } from "@/lib/mcp/upscale-controls";
const root = process.env.ENGUI_UPSCALE_WORKER_ROOT || "/var/lib/openclaw/.openclaw/workspace/projects/engui-endpoints/upscale_interpolation_runpod_hub";
const image={mediaType:"image",width:128,height:96};
const video={...image,mediaType:"video",fps:24};
const cases=[
 [{},image,false],
 [{resize:{shortSide:256,maxSide:512},seedVR:{seed:7,colorCorrection:"wavelet",inputNoise:0.01},output:{imageFormat:"webp",imageQuality:91}},image,false],
 [{mode:"interpolate",interpolation:{multiplier:3,fastMode:false}},video,false],
 [{mode:"upscale_and_interpolate",seedVR:{batchSize:9,temporalOverlap:2},output:{videoFormat:"vp9-webm",preserveAudio:false}},video,false],
 [{},video,true],
 [{resize:{scale:1.5},performance:{blocksToSwap:20,encodeTileSize:512,decodeTileSize:512}},image,false],
] as const;
describe("advanced upscale contract",()=>{
 it("uses identical contract at MCP and endpoint",()=>{
  expect(JSON.parse(readFileSync(root+"/upscale_contract.json","utf8"))).toMatchObject({groups:upscaleControlCapabilities.groups,version:1});
 });
 it.each(cases)("resolves exactly like the real Python endpoint %j", (options,source,legacy)=>{
  const expected=resolveUpscaleControls(options,source,legacy);
  const result=spawnSync("python3",["-c","import json,sys;sys.path.insert(0,sys.argv[1]);from upscale_controls import resolve_controls;d=json.load(sys.stdin);print(json.dumps(resolve_controls(d['wire'],d['source']['mediaType'],d['source']['width'],d['source']['height'],d['source'].get('fps'))))",root],
   {input:JSON.stringify({wire:expected.wire,source}),encoding:"utf8",timeout:5000});
  expect(result.status,result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual({effective:expected.effective,output:expected.output});
 });
 it.each([
  {resize:{scale:2,shortSide:128}}, {resize:{scale:5}}, {resize:{shortSide:127}},
  {seedVR:{model:"unknown"}},{seedVR:{batchSize:5}}, {output:{videoFormat:"h264-mp4"}},
  {output:{imageQuality:95}},{interpolation:{}},{mode:"interpolate"},
  {performance:{blocksToSwap:2,ditOffload:"none"}},{performance:{decodeTileSize:128}},
  {performance:{encodeTiled:false,encodeTileSize:512}},
 ])("rejects invalid/image-inapplicable options %j", o=>{
  expect(()=>resolveUpscaleControls(o,image)).toThrow();
 });
 it("strictly rejects unknown groups/types without coercion",()=>{
  expect(upscaleOptions.safeParse({arbitrary:"x"}).success).toBe(false);
  expect(upscaleOptions.safeParse({resize:{scale:true}}).success).toBe(false);
 });
 it("checks video-only consistency before inference",()=>{
  for(const o of [{mode:"interpolate",resize:{}},{mode:"interpolate",performance:{}},{seedVR:{batchSize:8}},{seedVR:{batchSize:1}},{output:{imageFormat:"png"}}])
   expect(()=>resolveUpscaleControls(o,video)).toThrow();
  expect(()=>resolveUpscaleControls({mode:"interpolate"},{...video,fps:null})).toThrow();
  expect(()=>resolveUpscaleControls({mode:"interpolate"},{...video,fps:200})).toThrow();
  expect(()=>resolveUpscaleControls({mode:"upscale"},video,true)).toThrow();
 });
 it("caps dimensions proportionally and rejects excess area",()=>{
  expect(resolveUpscaleControls({resize:{shortSide:512,maxSide:512}},image).output).toMatchObject({width:512,height:384});
  expect(()=>resolveUpscaleControls({resize:{shortSide:4096}},{...image,width:200,height:100})).toThrow();
 });
});
