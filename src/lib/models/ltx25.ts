import { z } from 'zod';
import { ltx25LoraSelections } from './ltx25Loras';

export const ltx25Settings = z.object({
    loras: ltx25LoraSelections.optional(),
    width: z.number().int().min(256).max(1280).multipleOf(64),
    height: z.number().int().min(256).max(1280).multipleOf(64),
    seed: z.number().int().min(0).max(2147483647),
    length: z.number().int().min(9).max(257).refine(n => (n - 1) % 8 === 0, 'Frame count must be 8k+1.'),
    frame_rate: z.union([z.literal(24), z.literal(25), z.literal(30)]),
}).strict().refine(s => s.width * s.height <= 983040, 'LTX-2.5 supports at most 983040 output pixels.');

export function ltx25ValidationError(prompt: string, settings: unknown): string | null {
    if (!prompt.trim() || prompt.length > 16000) return 'LTX-2.5 requires a prompt of 1–16000 characters.';
    const parsed = ltx25Settings.safeParse(settings);
    return parsed.success ? null : parsed.error.issues[0]?.message || 'Invalid LTX-2.5 settings.';
}
