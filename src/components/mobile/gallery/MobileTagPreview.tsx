"use client";
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Loader2, Tags } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useStudio } from '@/lib/context/StudioContext';
import { workspaceFetchFor } from '@/lib/workspaces/client';
import { previewErrorMessage, type TagPreviewView, type Verdict } from '@/lib/tagPreview/types';

const verdictLabel: Record<Verdict, string> = { yes: 'Matched', no: 'Not matched', unclear: 'Unclear', not_checked: 'Not checked' };
export default function MobileTagPreview({ assetId }: { assetId: string }) {
  const { activeWorkspaceId } = useStudio();
  return <Preview key={`${activeWorkspaceId}:${assetId}`} assetId={assetId} workspaceId={activeWorkspaceId || ''} />;
}
function Preview({ assetId, workspaceId }: { assetId: string; workspaceId: string }) {
  const [preview, setPreview] = useState<TagPreviewView | null>(null);
  const [loading, setLoading] = useState(true);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(false);
  const active = useRef(true); const pending = useRef(false); const requestKey = useRef<string | null>(null);
  const fetcher = useRef(workspaceFetchFor(workspaceId));
  const endpoint = `/api/mobile/tag-previews/${encodeURIComponent(assetId)}`;
  const generation = useRef(0);
  useEffect(() => {
    active.current = true; const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const version = generation.current;
      try {
        const response = await fetcher.current(endpoint, { signal: controller.signal, cache: 'no-store' }); const data = await response.json();
        if (!active.current || version !== generation.current) return;
        if (!response.ok || !data.success) { setError(previewErrorMessage(data.code)); return; }
        setPreview(data.preview); setError('');
      } catch { if (!controller.signal.aborted && active.current) setError('Could not refresh the test. Reconnecting…'); }
      finally { if (active.current) { setLoading(false); timer = setTimeout(poll, 2500); } }
    };
    void poll();
    return () => { active.current = false; controller.abort(); clearTimeout(timer); };
  }, [endpoint]);
  const run = async (cancel = false) => {
    if (pending.current) return;
    pending.current = true; setWriting(true); setError(''); generation.current++;
    if (!cancel) { setExpanded(true); requestKey.current ||= crypto.randomUUID(); }
    try {
      const response = await fetcher.current(endpoint, { method: cancel ? 'DELETE' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cancel ? { id: preview?.id } : { requestKey: requestKey.current }) });
      const data = await response.json();
      if (!active.current) return;
      if (!response.ok || !data.success) { setError(previewErrorMessage(data.code)); return; }
      generation.current++; setPreview(data.preview); requestKey.current = null;
    } catch { if (active.current) setError('Connection lost. Retry safely or wait for the test status.'); }
    finally { pending.current = false; if (active.current) setWriting(false); }
  };
  const running = preview?.status === 'running';
  const matches = preview?.result?.tags.filter(tag => tag.visual === 'yes' || tag.prompt === 'yes') || [];
  return <section className="space-y-3 rounded-lg border border-border p-3" aria-label="Tag recognition preview">
    <div><h2 className="font-medium">Test tags</h2><p className="text-xs text-muted-foreground">Preview only. Existing tags will not change. Video tests use the cover, not the video.</p></div>
    <div className="flex flex-wrap gap-2">
      <Button type="button" onClick={() => void run()} disabled={loading || writing || running || !workspaceId}><Tags className="mr-2 h-4 w-4" />{running ? 'Testing…' : preview ? 'Test again' : 'Test tags'}</Button>
      {running ? <Button type="button" variant="outline" disabled={writing} onClick={() => void run(true)}>Cancel test</Button> : null}
      <Link href="/m/gallery/tags" className="self-center text-sm underline">Tag dictionary</Link>
    </div>
    {loading || running ? <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />{loading ? 'Loading test status…' : 'Testing with the local model. You can leave and return.'}</p> : null}
    {error ? <p role="alert" className="text-sm text-red-400">{error}</p> : null}
    {preview?.status === 'failed' ? <p role="alert" className="text-sm text-red-400">{previewErrorMessage(preview.errorCode)} <span className="font-mono">({preview.errorCode})</span></p> : null}
    {preview?.status === 'cancelled' ? <p role="status" className="text-sm">Test cancelled. No tags were changed.</p> : null}
    {preview?.stale ? <p className="text-sm text-amber-400">The dictionary or source changed since this test. Run a new test.</p> : null}
    {preview?.result ? <div className="space-y-3">
      <p className="text-sm">{matches.length ? `${matches.length} matched tags` : 'No tags matched.'}</p>
      {!preview.result.promptAvailable ? <p className="text-xs text-muted-foreground">No saved prompt. Prompt evidence was not checked.</p> : null}
      <button type="button" className="text-sm underline" onClick={() => setExpanded(!expanded)}>{expanded ? 'Show matches only' : 'Show all decisions'}</button>
      {(expanded ? preview.result.tags : matches).map(tag => <div key={tag.id} className="rounded border border-border p-2 text-sm">
        <p className="break-words font-medium">{tag.name}</p>
        <p>{preview.result?.mediaKind === 'video' ? 'Cover' : 'Image'}: {verdictLabel[tag.visual]}</p>
        <p>Prompt: {verdictLabel[tag.prompt]}</p>
      </div>)}
      <p className="text-xs text-muted-foreground">Prompt matches describe intended content, not visual confirmation. Unclear is not a match.</p>
    </div> : null}
    {preview ? <p className="break-all text-xs text-muted-foreground">{preview.model} · {preview.ruleVersion} · {new Date(preview.createdAt).toLocaleString()}</p> : null}
  </section>;
}
