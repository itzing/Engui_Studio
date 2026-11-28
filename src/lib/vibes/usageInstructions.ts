import { z } from 'zod';

export const VIBE_USAGE_INSTRUCTIONS_MAX_LENGTH = 8000;
// Selection guidance is metadata, never generation prompt content.
export const vibeUsageInstructionsSchema = z.string().trim().max(VIBE_USAGE_INSTRUCTIONS_MAX_LENGTH);
