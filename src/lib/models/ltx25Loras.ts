import { z } from 'zod';
import { LORA_WEIGHT_MIN, LORA_WEIGHT_MAX, parseLoraWeightInput } from '@/lib/lora/loraWeightInput';

// Immutable baked assets, not workspace/S3 LoRAs. IDs are the wire contract.
export const LTX25_LORAS = [
    { id: 'dr34ml4y-lt3x-v3', name: 'DR34ML4Y LT3X V3', fileName: 'DR34ML4Y_LT3X_V3.safetensors', fileSize: '1940553800', sha256: '79aa47aafc9079dfac59bf1ddef722bc1878f775e19887e67c534d7615347efc' },
    { id: 'synthp', name: 'SynthP', fileName: 'SynthP.safetensors', fileSize: '352753384', sha256: '7b730a1d7442d370d8224fae6f2650d703583b996955516fe145f964c25ce3c9' },
] as const;
export const ltx25LoraSelections = z.array(z.object({
    id: z.enum(['dr34ml4y-lt3x-v3', 'synthp']),
    weight: z.number().finite().min(LORA_WEIGHT_MIN).max(LORA_WEIGHT_MAX),
}).strict()).max(2).refine(items => new Set(items.map(item => item.id)).size === items.length, 'Choose each LTX LoRA only once.');
export const LTX25_SELECTOR_FILES = LTX25_LORAS.map(lora => ({
    ...lora, baked: true, s3Path: lora.id, s3Url: '', extension: 'safetensors', uploadedAt: '', baseModel: 'ltx25', targetOverride: 'video',
}));

// Keep editing drafts as text; normalize either decimal separator only for validation/submission.
export function parseLtx25LoraWeightInput(value: unknown) {
    return parseLoraWeightInput(typeof value === 'string' ? value.replace(',', '.') : value);
}

export function ltx25GenerationSettings(values: Record<string, unknown>) {
    const generation = Object.fromEntries(['width', 'height', 'seed', 'length', 'frame_rate'].map(key => [key, Number(values[key])]));
    const loras = [1, 2].filter(i => values[`ltxLora${i}`] !== undefined && values[`ltxLora${i}`] !== '').map(i => ({
        id: values[`ltxLora${i}`],
        weight: parseLtx25LoraWeightInput(values[`ltxLoraWeight${i}`] === undefined ? 1 : values[`ltxLoraWeight${i}`]).value ?? NaN,
    }));
    return { ...generation, ...(loras.length ? { loras } : {}) };
}
