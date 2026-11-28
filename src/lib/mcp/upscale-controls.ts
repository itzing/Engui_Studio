import { z } from "zod";
import contract from "./upscale-contract.json";

type Field = { type: string; default: unknown; min?: number; max?: number; values?: (string|number)[];
 multipleOf?: number; imageOnly?: boolean; videoOnly?: boolean; videoDefault?: unknown; description?: string };
const groups = contract.groups as Record<string, Record<string, Field>>;
function fieldSchema(f: Field): z.ZodTypeAny {
 let s: z.ZodTypeAny;
 if (f.type === "boolean") s = z.boolean();
 else if (f.type === "enum") s = z.union(f.values!.map(v => z.literal(v)) as [z.ZodLiteral<any>, z.ZodLiteral<any>, ...z.ZodLiteral<any>[]]);
 else {
  let n = z.number().finite().min(f.min!).max(f.max!);
  if (f.type === "integer") n = n.int();
  if (f.multipleOf) n = n.multipleOf(f.multipleOf);
  s = n;
 }
 return s.describe(f.description || "Default: " + JSON.stringify(f.default)).optional();
}
export const upscaleOptions = z.object({
 mode: z.enum(["upscale", "interpolate", "upscale_and_interpolate"]).optional()
  .describe("Video-only interpolation modes; interpolate bypasses SeedVR and preserves source dimensions."),
 ...Object.fromEntries(Object.entries(groups).map(([group, fields]) => [group,
  z.object(Object.fromEntries(Object.entries(fields).map(([key, f]) => [key, fieldSchema(f)]))).strict().optional()])),
}).strict();
export const upscaleControlCapabilities = {
 ...contract, modes: ["upscale", "interpolate", "upscale_and_interpolate"],
 legacy: "Omit options to keep the original endpoint workflow unchanged.",
 constraints: [
  "resize.scale and resize.shortSide are mutually exclusive.",
  "interpolate is video-only and rejects resize, seedVR and performance.",
  "interpolation settings require an interpolation mode; frameInterpolation:true cannot conflict with mode.",
  "seedVR.batchSize must be 4n+1; temporalOverlap must be smaller than batchSize.",
  "Tile overlap must be smaller than tile size; explicit tile sizes require tiling enabled.",
  "blocksToSwap/swapIoComponents require ditOffload=cpu.",
  "imageQuality is only for JPEG/WebP; JPEG flattens transparency on white.",
  "No prompt, LoRA, model switching, attention-kernel selection or persistent model-cache controls.",
  "Output dimensions are estimates; model alignment can slightly adjust them.",
 ],
};
export function resolveUpscaleControls(raw: unknown, media: {mediaType: string; width: number; height: number; fps?: number|null}, legacyInterpolation = false) {
 const o = upscaleOptions.parse(raw) as Record<string, any>;
 const bad = (s: string): never => { throw new Error(s); };
 const mode = o.mode || (legacyInterpolation ? "upscale_and_interpolate" : "upscale");
 const video = media.mediaType === "video", interpolate = mode !== "upscale", upscale = mode !== "interpolate";
 if (legacyInterpolation && mode === "upscale") bad("frameInterpolation:true conflicts with mode=upscale.");
 if (!video && interpolate) bad("Interpolation is video-only.");
 if (!upscale && ["resize","seedVR","performance"].some(k => o[k] !== undefined)) bad("Interpolation-only rejects resize, seedVR and performance.");
 if (!interpolate && o.interpolation !== undefined) bad("Interpolation controls require an interpolation mode.");
 if (o.resize?.scale !== undefined && o.resize?.shortSide !== undefined) bad("Select scale OR shortSide.");
 const effective: Record<string, any> = {version:1, mode};
 for (const [group, fields] of Object.entries(groups)) {
  if ((!upscale && ["resize","seedVR","performance"].includes(group)) || (!interpolate && group === "interpolation")) continue;
  effective[group] = {};
  for (const [key, f] of Object.entries(fields)) {
   if ((f.videoOnly && !video) || (f.imageOnly && video)) {
    if (o[group]?.[key] !== undefined) bad(group+"."+key+" does not apply to this media type.");
    continue;
   }
   const value = o[group]?.[key] ?? (video && f.videoDefault !== undefined ? f.videoDefault : f.default);
   if (value !== null) effective[group][key] = value;
  }
 }
 if (upscale) {
  const p = effective.performance, s = effective.seedVR;
  if (video && ((s.batchSize - 1) % 4 !== 0 || s.temporalOverlap >= s.batchSize)) bad("batchSize must be 4n+1 and exceed temporalOverlap.");
  for (const prefix of ["encode","decode"]) {
   if (p[prefix+"TileOverlap"] >= p[prefix+"TileSize"]) bad("Tile overlap must be smaller than tile size.");
   if (!p[prefix+"Tiled"] && (o.performance?.[prefix+"TileSize"] !== undefined || o.performance?.[prefix+"TileOverlap"] !== undefined)) bad("Explicit tile dimensions require tiling enabled.");
  }
  if ((p.blocksToSwap > 0 || p.swapIoComponents) && p.ditOffload !== "cpu") bad("Block/IO swapping requires ditOffload=cpu.");
 }
 if (!video && (o.output?.imageQuality !== undefined) && effective.output.imageFormat === "png") bad("PNG is lossless; imageQuality only applies to JPEG/WebP.");
 let width = media.width, height = media.height;
 if (upscale) {
  const shortest = Math.min(width,height);
  const shortSide = o.resize?.shortSide ?? Math.max(64, Math.floor(shortest*effective.resize.scale/2)*2);
  if (shortSide > 4096) bad("Target short side exceeds 4096; select a smaller target.");
  let factor = shortSide / shortest;
  factor = Math.min(factor, effective.resize.maxSide / Math.max(width,height));
  width = Math.max(2,Math.floor(width*factor/2)*2);
  height = Math.max(2,Math.floor(height*factor/2)*2);
  effective.resize = {shortSide, maxSide:effective.resize.maxSide};
 }
 if (width*height > contract.limits.maxOutputPixels || Math.max(width,height) > contract.limits.maxOutputSide) bad("Output exceeds supported pixel/edge limits.");
 const fps = interpolate ? (media.fps || 0)*effective.interpolation.multiplier : (media.fps ?? null);
 if (interpolate && (!fps || !Number.isFinite(fps) || fps > contract.limits.maxOutputFps)) bad("Interpolation requires a known positive source FPS and output FPS <=240.");
 return {
  wire: { version: 1, ...o, mode },
  effective,
  output: { width, height, dimensionsEstimated: upscale, fps, format: video ? effective.output.videoFormat : effective.output.imageFormat },
  taskType: mode === "upscale" ? "upscale" : mode === "interpolate" ? "interpolation" : "upscale_and_interpolation",
 };
}
