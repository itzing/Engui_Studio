import { z } from 'zod';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireWorkspaceId } from '@/lib/workspaces/context';
import { TAG_SOURCES, TAG_ERROR_MESSAGES } from './types';

const name = z.string().transform(value => value.normalize('NFKC').trim().replace(/\s+/gu, ' '))
  .pipe(z.string().min(1).max(80).refine(value => !/[\u0000-\u001f\u007f]/u.test(value)));
const fields = {
  name,
  description: z.string().trim().max(2000),
  source: z.enum(TAG_SOURCES),
  enabled: z.boolean(),
};
export const createTagSchema = z.object({
  ...fields, description: fields.description.default(''), source: fields.source.default('visual'), enabled: fields.enabled.default(true),
}).strict();
export const updateTagSchema = z.object({ ...fields, revision: z.number().int().positive() }).strict();
const select = { id: true, name: true, description: true, source: true, enabled: true, revision: true } as const;
const headers = { 'Cache-Control': 'private, no-store', Vary: 'x-workspace-id' };
export const tagResponse = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });
export const tagError = (code: string, status: number) => tagResponse({ success: false, code, error: TAG_ERROR_MESSAGES[code] }, status);

export function unexpectedTagError(error: unknown) {
  // Never log Prisma exceptions: they may embed the real tag name or description.
  const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
  if (code === 'P2002') return tagError('DUPLICATE_NAME', 409);
  if (code === 'P2025') return tagError('NOT_FOUND', 404);
  return tagError('UNAVAILABLE', 500);
}
export async function listTags() {
  return prisma.tagDefinition.findMany({ where: { workspaceId: requireWorkspaceId() }, select, orderBy: [{ normalizedName: 'asc' }, { id: 'asc' }] });
}
export async function createTag(input: z.infer<typeof createTagSchema>) {
  return prisma.tagDefinition.create({ data: { ...input, workspaceId: requireWorkspaceId(), normalizedName: input.name.toLowerCase() }, select });
}
export async function updateTag(id: string, input: z.infer<typeof updateTagSchema>) {
  const workspaceId = requireWorkspaceId();
  return prisma.$transaction(async tx => {
    const { revision, ...draft } = input;
    const changed = await tx.tagDefinition.updateMany({
      where: { id, workspaceId, revision },
      data: { ...draft, normalizedName: draft.name.toLowerCase(), revision: { increment: 1 } },
    });
    if (!changed.count) {
      const existing = await tx.tagDefinition.findFirst({ where: { id, workspaceId }, select: { id: true } });
      return { kind: existing ? 'conflict' : 'missing' } as const;
    }
    const tag = await tx.tagDefinition.findFirstOrThrow({ where: { id, workspaceId }, select });
    return { kind: 'updated', tag } as const;
  });
}
