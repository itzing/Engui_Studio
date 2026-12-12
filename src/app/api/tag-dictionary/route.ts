import { withWorkspaceRoute } from '@/lib/workspaces/route';
import { createTag, createTagSchema, listTags, tagResponse, tagError, unexpectedTagError } from '@/lib/tagDictionary/server';

export const GET = withWorkspaceRoute(async () => {
  try { return tagResponse({ success: true, tags: await listTags() }); }
  catch (error) { return unexpectedTagError(error); }
});
export const POST = withWorkspaceRoute(async request => {
  const parsed = createTagSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return tagError('INVALID_INPUT', 400);
  try { return tagResponse({ success: true, tag: await createTag(parsed.data) }, 201); }
  catch (error) { return unexpectedTagError(error); }
});
