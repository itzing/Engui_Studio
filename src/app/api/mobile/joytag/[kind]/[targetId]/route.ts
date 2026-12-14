import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withWorkspaceRoute } from '@/lib/workspaces/route';
import { getJoyTag, startJoyTag, cancelJoyTag } from '@/lib/joytag/server';
import { JoyTagError, joyTagCode, joyTagErrorMessage } from '@/lib/joytag/types';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ kind: string; targetId: string }> };
const reply = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { 'Cache-Control': 'private, no-store', Vary: 'x-workspace-id' } });
function route(method: 'GET' | 'POST' | 'DELETE') {
  const handler = withWorkspaceRoute(async (request: Request, { params }: Context) => {
    const { kind, targetId } = await params;
    if (!['gallery','jobs'].includes(kind)) throw new JoyTagError('NOT_FOUND', 404);
    const outputId = new URL(request.url).searchParams.get('outputId') || '';
    if ((kind === 'gallery' && outputId) || (kind === 'jobs' && !/^output-[1-9][0-9]{0,3}$/.test(outputId))) throw new JoyTagError('INVALID_INPUT');
    const target = { kind: kind as 'gallery' | 'jobs', targetId, outputId };
    if (method === 'GET') return reply({ success: true, run: await getJoyTag(target) });
    const text = await request.text(); if (text.length > 1024) throw new JoyTagError('INVALID_INPUT');
    const schema = method === 'POST' ? z.object({ requestKey: z.string().uuid() }).strict() : z.object({ id: z.string().uuid() }).strict();
    let body: unknown; try { body = JSON.parse(text); } catch { throw new JoyTagError('INVALID_INPUT'); }
    const parsed = schema.safeParse(body); if (!parsed.success) throw new JoyTagError('INVALID_INPUT');
    const run = 'requestKey' in parsed.data ? await startJoyTag(target, parsed.data.requestKey) : await cancelJoyTag(target, parsed.data.id);
    return reply({ success: true, run }, method === 'POST' ? 202 : 200);
  }, 'content');
  return async (request: Request, context: Context) => {
    try { const response = await handler(request, context); response.headers.set('Cache-Control', 'private, no-store'); return response; }
    catch (error) {
      const code = joyTagCode(error);
      const status = code === 'NOT_FOUND' ? 404 : error instanceof JoyTagError ? error.status : 500;
      return reply({ success: false, code, error: joyTagErrorMessage(code) }, status);
    }
  };
}
export const GET = route('GET');
export const POST = route('POST');
export const DELETE = route('DELETE');
