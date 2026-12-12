import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { PrismaClient } from '@prisma/client';

let db: PrismaClient;
let GET: typeof import('@/app/api/tag-dictionary/route').GET;
let POST: typeof import('@/app/api/tag-dictionary/route').POST;
let PATCH: typeof import('@/app/api/tag-dictionary/[id]/route').PATCH;
let dir: string;
let failList = false;
const previousUrl = process.env.ENGUI_DATABASE_URL;
const workspaceA = 'test-dictionary-a';
const workspaceB = 'test-dictionary-b';
const draft = { name: 'Blue circle', description: 'A synthetic blue circle.', source: 'visual', enabled: true };
function request(method = 'GET', body?: unknown, workspace: string | null = workspaceA) {
  return new Request('http://localhost/api/tag-dictionary', { method, headers: { ...(workspace ? { 'x-workspace-id': workspace } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}
const patch = (id: string, body: unknown, workspace = workspaceA) => PATCH(request('PATCH', body, workspace), { params: Promise.resolve({ id }) });
async function create(body: unknown = draft, workspace = workspaceA) { return POST(request('POST', body, workspace)); }

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'engui-dictionary-test-'));
  const url = `file:${path.join(dir, 'test.db')}`;
  const schema = readFileSync('prisma/schema.prisma', 'utf8').replace('file:./db/database.db', url);
  const schemaPath = path.join(dir, 'schema.prisma'); writeFileSync(schemaPath, schema);
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'db', 'push', '--schema', schemaPath, '--skip-generate'], { stdio: 'pipe' });
  process.env.ENGUI_DATABASE_URL = url;
  db = (await import('@/lib/prisma')).prisma;
  db.$use(async (params, next) => {
    if (failList && params.model === 'TagDefinition' && params.action === 'findMany') throw new Error('SYNTHETIC_PRIVATE_MARKER');
    return next(params);
  });
  ({ GET, POST } = await import('@/app/api/tag-dictionary/route'));
  ({ PATCH } = await import('@/app/api/tag-dictionary/[id]/route'));
  for (const id of [workspaceA, workspaceB]) await db.workspace.create({ data: { id, userId: 'user-with-settings', name: id } });
}, 60000);
beforeEach(async () => { await db.tagDefinition.deleteMany({}); });
afterAll(async () => {
  await db?.$disconnect();
  const shared = globalThis as typeof globalThis & { enguiAuditPrisma?: PrismaClient };
  await shared.enguiAuditPrisma?.$disconnect();
  if (previousUrl === undefined) delete process.env.ENGUI_DATABASE_URL; else process.env.ENGUI_DATABASE_URL = previousUrl;
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('workspace tag dictionary API with synthetic SQLite data', () => {
  it('creates defaults, persists across clients and lists only public vocabulary fields', async () => {
    const response = await create({ name: '  Blue   circle  ' });
    expect(response.status).toBe(201);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const { tag } = await response.json();
    expect(tag).toMatchObject({ name: 'Blue circle', source: 'visual', description: '', enabled: true, revision: 1 });
    const { PrismaClient: Client } = await import('@prisma/client');
    const reader = new Client({ datasourceUrl: process.env.ENGUI_DATABASE_URL, log: [] });
    try { expect(await reader.tagDefinition.count({ where: { id: tag.id } })).toBe(1); } finally { await reader.$disconnect(); }
    const payload = await (await GET(request())).json();
    expect(payload.tags).toEqual([tag]);
    expect(Object.keys(tag).sort()).toEqual(['description','enabled','id','name','revision','source'].sort());
  });
  it('isolates lists and rejects foreign IDs without exposing their existence', async () => {
    const { tag } = await (await create()).json();
    expect((await (await GET(request('GET', undefined, workspaceB))).json()).tags).toEqual([]);
    expect((await patch(tag.id, { ...draft, revision: 1, name: 'Changed' }, workspaceB)).status).toBe(404);
    expect((await db.tagDefinition.findUniqueOrThrow({ where: { id: tag.id } })).name).toBe(draft.name);
    expect((await create(draft, workspaceB)).status).toBe(201);
  });
  it('requires an active owned workspace and rejects conflicting selectors', async () => {
    expect((await GET(request('GET', undefined, null))).status).toBe(400);
    expect((await GET(request('GET', undefined, 'missing'))).status).toBe(404);
    const mismatched = new Request(`http://localhost/api/tag-dictionary?workspaceId=${workspaceB}`, { headers: { 'x-workspace-id': workspaceA } });
    expect((await GET(mismatched)).status).toBe(403);
    await db.workspace.update({ where: { id: workspaceB }, data: { lifecycle: 'deleting' } });
    try { expect((await create(draft, workspaceB)).status).toBe(409); }
    finally { await db.workspace.update({ where: { id: workspaceB }, data: { lifecycle: 'active' } }); }
  });
  it('normalizes duplicate names, including Unicode variants and disabled tags', async () => {
    await create({ ...draft, enabled: false });
    const response = await create({ ...draft, name: '  ＢＬＵＥ   CIRCLE ' });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'DUPLICATE_NAME' });
    expect(await db.tagDefinition.count({})).toBe(1);
  });
  it('renames and changes source, then disables and re-enables using stable IDs', async () => {
    const { tag } = await (await create()).json();
    for (const [revision, enabled] of [[1, false], [2, true]] as const) {
      const response = await patch(tag.id, { ...draft, name: 'Round shape', source: 'both', revision, enabled });
      expect(response.status).toBe(200);
      expect((await response.json()).tag).toMatchObject({ id: tag.id, name: 'Round shape', source: 'both', enabled, revision: revision + 1 });
    }
  });
  it('rejects a stale edit instead of overwriting the first writer', async () => {
    const { tag } = await (await create()).json();
    expect((await patch(tag.id, { ...draft, name: 'First edit', revision: 1 })).status).toBe(200);
    const response = await patch(tag.id, { ...draft, name: 'Stale edit', revision: 1 });
    expect(response.status).toBe(409); expect((await response.json()).code).toBe('REVISION_CONFLICT');
    expect((await db.tagDefinition.findUniqueOrThrow({ where: { id: tag.id } })).name).toBe('First edit');
  });
  it('rolls back a duplicate rename', async () => {
    const { tag } = await (await create()).json();
    await create({ ...draft, name: 'Square' });
    expect((await patch(tag.id, { ...draft, name: 'square', revision: 1 })).status).toBe(409);
    expect((await db.tagDefinition.findUniqueOrThrow({ where: { id: tag.id } })).revision).toBe(1);
  });
  it.each([{ name: ' ' }, { name: 'x'.repeat(81) }, { ...draft, description: 'x'.repeat(2001) }, { ...draft, source: 'unknown' }, { ...draft, enabled: 'true' }, { ...draft, id: 'injected' }])('rejects invalid input without echoing it (case %#)', async body => {
    const response = await create(body);
    expect(response.status).toBe(400); expect((await response.json()).code).toBe('INVALID_INPUT');
    expect(await db.tagDefinition.count({})).toBe(0);
  });
  it('requires a revision and handles malformed JSON safely', async () => {
    expect((await patch('unknown', draft)).status).toBe(400);
    const response = await POST(new Request('http://localhost/api/tag-dictionary', { method: 'POST', headers: { 'x-workspace-id': workspaceA, 'content-type': 'application/json' }, body: '{invalid' }));
    expect(response.status).toBe(400);
  });
  it('returns a fixed error and never logs an exception containing content', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    failList = true;
    try {
      const response = await GET(request());
      expect(response.status).toBe(500);
      expect(await response.text()).not.toContain('SYNTHETIC_PRIVATE_MARKER');
      expect(log).not.toHaveBeenCalled();
    } finally { failList = false; log.mockRestore(); }
  });
});
