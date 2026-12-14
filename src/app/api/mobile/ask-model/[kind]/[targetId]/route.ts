import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withWorkspaceRoute } from '@/lib/workspaces/route';
import { AskError, safeAskCode, getAsk, startAsk, cancelAsk } from '@/lib/askModel/server';
import { askErrorMessage } from '@/lib/askModel/types';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ kind: string; targetId: string }> };
const reply = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { 'Cache-Control': 'private, no-store', Vary: 'x-workspace-id' } });
function route(method: 'GET' | 'POST' | 'DELETE') {
  const handler = withWorkspaceRoute(async (request: Request, { params }: Context) => {
    const { kind, targetId } = await params;
    if (!['gallery','jobs'].includes(kind)) throw new AskError('NOT_FOUND', 404);
    const outputId = new URL(request.url).searchParams.get('outputId') || '';
    if ((kind === 'gallery' && outputId) || (kind === 'jobs' && !/^output-[1-9][0-9]{0,3}$/.test(outputId))) throw new AskError('INVALID_INPUT');
    const target = { kind: kind as 'gallery' | 'jobs', targetId, outputId };
    if (method === 'GET') return reply({ success: true, run: await getAsk(target) });
    // Bound payload before JSON parsing; content is never included in an error.
    const text = await request.text(); if (text.length > 30000) throw new AskError('INVALID_INPUT');
    const schema = method === 'POST' ? z.object({ requestKey: z.string().uuid(), modelKey: z.string().max(80), question: z.string().min(1).max(4000) }).strict() : z.object({ id: z.string().uuid() }).strict();
    let body: unknown; try { body = JSON.parse(text); } catch { throw new AskError('INVALID_INPUT'); }
    const parsed = schema.safeParse(body); if (!parsed.success) throw new AskError('INVALID_INPUT');
    const run = 'question' in parsed.data ? await startAsk(target, parsed.data.question, parsed.data.modelKey, parsed.data.requestKey) : await cancelAsk(target, parsed.data.id);
    return reply({ success: true, run }, method === 'POST' ? 202 : 200);
  }, 'content');
  return async (request: Request, context: Context) => {
    try { const response = await handler(request, context); response.headers.set('Cache-Control', 'private, no-store'); return response; }
    catch (error) { const code = safeAskCode(error); return reply({ success: false, code, error: askErrorMessage(code) }, error instanceof AskError ? error.status : 500); }
  };
}
export const GET = route('GET');
export const POST = route('POST');
export const DELETE = route('DELETE');
