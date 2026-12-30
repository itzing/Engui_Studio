import { getModelById } from '@/lib/models/modelConfig';
import { ltx25LoraSelections } from '@/lib/models/ltx25Loras';

const sourcePath = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const record = (value: unknown): Record<string, any> | null => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : null;

// Only compatible LTX parameters are restored. An empty LoRA set clears any old draft selection.
export function ltx25ReuseOptions(snapshot: Record<string, any>) {
  const options: Record<string, any> = {};
  for (const parameter of getModelById('ltx25')?.parameters || []) {
    if (parameter.default !== undefined) options[parameter.name] = parameter.default;
    if (snapshot[parameter.name] !== undefined && snapshot[parameter.name] !== null) options[parameter.name] = snapshot[parameter.name];
  }
  if (Array.isArray(snapshot.loras)) {
    const parsed = ltx25LoraSelections.safeParse(snapshot.loras);
    if (parsed.success) {
      options.ltxLora1 = ''; options.ltxLora2 = '';
      options.ltxLoraWeight1 = 1; options.ltxLoraWeight2 = 1;
      parsed.data.forEach((lora, index) => {
        options[`ltxLora${index + 1}`] = lora.id;
        options[`ltxLoraWeight${index + 1}`] = lora.weight;
      });
    }
  }
  for (const key of ['randomizeSeed', 'addPrompt', 'inputVideoPrompt', 'sourceImageGenerationSnapshot', 'promptWildcardSelections']) {
    if (snapshot[key] !== undefined) options[key] = snapshot[key];
  }
  return options;
}

export function buildLtx25ReusePayload(type: string, originalUrl: string, snapshot: Record<string, any>, jobImageInputPath?: string | null) {
  const sourceSnapshot = type === 'image' ? snapshot : record(snapshot.sourceImageGenerationSnapshot);
  const imageInputPath = type === 'image' ? originalUrl
    : sourcePath(jobImageInputPath) || sourcePath(snapshot.imageInputPath) || sourcePath(snapshot.image_path)
      || sourcePath(snapshot.sourceImageUrl) || sourcePath(snapshot.source_image)
      || sourcePath(sourceSnapshot?.galleryOriginalUrl) || sourcePath(sourceSnapshot?.imageInputPath)
      || sourcePath(sourceSnapshot?.image_path);
  const restoreLtxMetadata = type === 'video' && snapshot.modelId === 'ltx25';
  return {
    action: 'img2vid', type: 'video', modelId: 'ltx25',
    prompt: restoreLtxMetadata && typeof snapshot.prompt === 'string' ? snapshot.prompt : '',
    imageInputPath,
    sourceImageGenerationSnapshot: sourceSnapshot,
    preserveVideoDraftFields: !restoreLtxMetadata,
    options: {
      ...(restoreLtxMetadata ? ltx25ReuseOptions(snapshot) : {}),
      image_path: imageInputPath,
      ...(sourceSnapshot ? { sourceImageGenerationSnapshot: sourceSnapshot } : {}),
    },
  };
}
