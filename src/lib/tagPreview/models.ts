// Explicit model allowlist. Request callers cannot supply model paths or endpoints.
export const TAG_MODELS = [
  { id: 'qwen3-vl-8b-caption', label: 'Qwen3-VL 8B Caption', shortLabel: 'Qwen VL 8B', engineId: 'Qwen3-VL-8B-Abliterated-Caption-it.Q4_K_M.gguf', revision: 'caption-q4km-f16-c4096-v1-llama-767a4df74d7c' },
  { id: 'gemma4-e2b-qat', label: 'Gemma 4 E2B Heretic QAT', shortLabel: 'Gemma E2B', engineId: 'gemma4-e2b-qat', revision: '9922c559-5d4564b0-c4096-ngl99-fitoff-v1-llama-767a4df74d7c' },
  { id: 'qwen35-4b-heretic', label: 'Qwen3.5 4B Heretic', shortLabel: 'Qwen 3.5 4B', engineId: 'qwen35-4b-heretic', revision: 'b4d096b9-711c1123-c4096-v1-llama-767a4df74d7c' },
  { id: 'joycaption-beta-one-8b', label: 'JoyCaption Beta One 8B', shortLabel: 'JoyCaption 8B', engineId: 'joycaption-beta-one-8b', revision: 'e8ae55dd-94002cb5-c4096-ngl18-fitoff-v1-llama-767a4df74d7c' },
  { id: 'qwen3-vl-32b-runpod', label: 'RunPod · Qwen3-VL 32B Q8', shortLabel: 'RunPod Qwen 32B', engineId: 'qwen3-vl-32b-abliterated-q8', revision: '49c9c05f-q8-f16-c16384-llama-767a4df74d7c-v1' },
] as const;
export type TagModelId = typeof TAG_MODELS[number]['id'];
export const DEFAULT_TAG_MODEL: TagModelId = 'qwen3-vl-8b-caption';
export const tagModel = (id: string) => TAG_MODELS.find(model => model.id === id);
export const publicTagModels = () => TAG_MODELS.map(({ id, label, shortLabel }) => ({ id, label, shortLabel }));
export type TagModelOption = ReturnType<typeof publicTagModels>[number];
