import { NextRequest } from 'next/server';
import { withWorkspaceRoute } from '@/lib/workspaces/route';
import { updateTag, updateTagSchema, tagResponse, tagError, unexpectedTagError } from '@/lib/tagDictionary/server';

export const PATCH = withWorkspaceRoute(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const parsed = updateTagSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !id || id.length > 100) return tagError('INVALID_INPUT', 400);
  try {
    const result = await updateTag(id, parsed.data);
    if (result.kind === 'conflict') return tagError('REVISION_CONFLICT', 409);
    if (result.kind === 'missing') return tagError('NOT_FOUND', 404);
    return tagResponse({ success: true, tag: result.tag });
  } catch (error) { return unexpectedTagError(error); }
});
