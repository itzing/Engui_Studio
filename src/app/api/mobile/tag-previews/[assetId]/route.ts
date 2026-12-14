import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withWorkspaceRoute } from '@/lib/workspaces/route';
import { getTagPreviews, startTagPreview, cancelTagPreview } from '@/lib/tagPreview/server';
import { PreviewError, safeCode } from '@/lib/tagPreview/core';
import { previewErrorMessage } from '@/lib/tagPreview/types';
import { DEFAULT_TAG_MODEL, TAG_MODELS } from '@/lib/tagPreview/models';
const payload = (data: Awaited<ReturnType<typeof getTagPreviews>>) => ({ success: true, ...data, preview: data.previews.find(row => row.modelKey === DEFAULT_TAG_MODEL) || null });
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ assetId: string }> };
const headers = { 'Cache-Control': 'private, no-store', Vary: 'x-workspace-id' };
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers });
function route(method: 'GET' | 'POST' | 'DELETE') {
  const handler = withWorkspaceRoute(async (request: Request, { params }: Context) => {
    const { assetId } = await params;
    if (method === 'GET') return reply(payload(await getTagPreviews(assetId)));
    const schema = method === 'POST' ? z.object({ requestKey: z.string().uuid(), modelIds: z.array(z.string()).min(1).max(TAG_MODELS.length).optional() }).strict() : z.object({ id: z.string().uuid() }).strict();
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new PreviewError('INVALID_INPUT');
    const preview = 'requestKey' in parsed.data ? await startTagPreview(assetId, parsed.data.requestKey, parsed.data.modelIds) : await cancelTagPreview(assetId, parsed.data.id);
    return reply(payload(preview), method === 'POST' ? 202 : 200);
 }, 'content');
 return async (request: Request, context: Context) => {
   try { const response = await handler(request, context); response.headers.set('Cache-Control', 'private, no-store'); return response; }
   catch (error) { const code = safeCode(error); return reply({ success: false, code, error: previewErrorMessage(code) }, error instanceof PreviewError ? error.status : 500); }
 };
}
export const GET = route('GET');
export const POST = route('POST');
export const DELETE = route('DELETE');
