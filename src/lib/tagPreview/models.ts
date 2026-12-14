// Explicit model allowlist. Request callers cannot supply model paths or endpoints.
export const TAG_MODELS = [
  { id: 'qwen3-vl-8b-caption', label: 'Qwen3-VL 8B Caption', shortLabel: 'Qwen VL 8B', engineId: 'Qwen3-VL-8B-Abliterated-Caption-it.Q4_K_M.gguf', revision: 'caption-q4km-f16-c4096-v1-llama-767a4df74d7c' },
  { id: 'qwen3-vl-32b-runpod', label: 'RunPod · Qwen3-VL 32B Q8', shortLabel: 'RunPod Qwen 32B', engineId: 'qwen3-vl-32b-abliterated-q8', revision: '49c9c05f-q8-f16-c16384-llama-767a4df74d7c-v1' },
] as const;
export type TagModelId = typeof TAG_MODELS[number]['id'];
export const DEFAULT_TAG_MODEL: TagModelId = 'qwen3-vl-8b-caption';
export const tagModel = (id: string) => TAG_MODELS.find(model => model.id === id);
export const publicTagModels = () => TAG_MODELS.map(({ id, label, shortLabel }) => ({ id, label, shortLabel }));
export type TagModelOption = ReturnType<typeof publicTagModels>[number];
