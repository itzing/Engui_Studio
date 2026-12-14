"use client";
import React, { useEffect, useRef, useState } from 'react';
import { useStudio } from '@/lib/context/StudioContext';
import { workspaceFetchFor } from '@/lib/workspaces/client';
import { joyTagErrorMessage, pendingJoyTag, type JoyTagView } from '@/lib/joytag/types';
import { Button } from '@/components/ui/button';
type Props = { kind: 'gallery' | 'jobs'; targetId: string; outputs?: { outputId: string; type: string }[] };
export default function MobileJoyTag(props: Props) {
  const { activeWorkspaceId } = useStudio();
  return <Target key={`${activeWorkspaceId}:${props.kind}:${props.targetId}`} {...props} workspaceId={activeWorkspaceId || ''} />;
}
function Target({ kind, targetId, outputs = [], workspaceId }: Props & { workspaceId: string }) {
  const [selected, setSelected] = useState(outputs[0]?.outputId || '');
  const outputId = kind === 'jobs' ? (outputs.find(output => output.outputId === selected)?.outputId || outputs[0]?.outputId || '') : '';
  return <section className="space-y-3 rounded-lg border border-border p-3" aria-label="JoyTag">
    <div><h2 className="font-medium">JoyTag · Local GPU</h2><p className="text-xs text-muted-foreground">Built-in tags for this image or video cover. Your tag dictionary is not used. Asset tags will not change.</p></div>
    {outputs.length > 1 ? <label className="block text-sm">Output<select aria-label="JoyTag output" value={outputId} onChange={event => setSelected(event.target.value)} className="mt-1 min-h-11 w-full rounded border border-border bg-background px-2">{outputs.map((output, i) => <option key={output.outputId} value={output.outputId}>Output {i + 1} · {output.type}</option>)}</select></label> : null}
    <Result key={outputId} kind={kind} targetId={targetId} outputId={outputId} workspaceId={workspaceId} />
  </section>;
}
function Result({ kind, targetId, outputId, workspaceId }: { kind: 'gallery' | 'jobs'; targetId: string; outputId: string; workspaceId: string }) {
  const [run, setRun] = useState<JoyTagView | null>(null);
  const [loading, setLoading] = useState(true), [writing, setWriting] = useState(false);
  const [error, setError] = useState(''), [refreshError, setRefreshError] = useState('');
  const [threshold, setThreshold] = useState('0.4'), [search, setSearch] = useState(''), [limit, setLimit] = useState(50);
  const mounted = useRef(true), busy = useRef(false), generation = useRef(0), requestKey = useRef<string | null>(null);
  const fetcher = useRef(workspaceFetchFor(workspaceId));
  const endpoint = `/api/mobile/joytag/${kind}/${encodeURIComponent(targetId)}${outputId ? '?outputId=' + encodeURIComponent(outputId) : ''}`;
  useEffect(() => {
    mounted.current = true; const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const version = generation.current; let delay = 10000;
      try {
        const response = await fetcher.current(endpoint, { signal: controller.signal, cache: 'no-store' }); const data = await response.json();
        if (!mounted.current || version !== generation.current) return;
        if (!response.ok || !data.success) { setRefreshError(joyTagErrorMessage(data.code)); return; }
        setRun(data.run); setRefreshError('');
        if (data.run && pendingJoyTag(data.run.status)) delay = 750;
      } catch { if (!controller.signal.aborted) setRefreshError('Could not refresh JoyTag. Reconnecting…'); }
      finally { if (mounted.current) { setLoading(false); timer = setTimeout(poll, delay); } }
    };
    void poll(); return () => { mounted.current = false; controller.abort(); clearTimeout(timer); };
  }, [endpoint, writing]);
  const running = !!run && pendingJoyTag(run.status);
  const submit = async (cancel = false) => {
    if (busy.current || (cancel && !run)) return;
    busy.current = true; setWriting(true); setError(''); generation.current++;
    if (!cancel && !requestKey.current) requestKey.current = crypto.randomUUID();
    try {
      const response = await fetcher.current(endpoint, { method: cancel ? 'DELETE' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cancel ? { id: run!.id } : { requestKey: requestKey.current }) });
      const data = await response.json(); if (!mounted.current) return;
      if (!response.ok || !data.success) { setError(joyTagErrorMessage(data.code)); return; }
      generation.current++; setRun(data.run); requestKey.current = null; setLimit(50);
    } catch { if (mounted.current) setError('Connection lost. Retry safely or wait for the saved status.'); }
    finally { busy.current = false; if (mounted.current) setWriting(false); }
  };
  const scores = run?.result?.scores || [];
  const visible = scores.filter(item => item.score >= Number(threshold) && item.tag.toLowerCase().includes(search.toLowerCase()));
  return <div className="space-y-3">
    <div className="flex gap-2"><Button onClick={() => void submit()} disabled={loading || writing || running || !workspaceId}>JoyTag</Button>{running ? <Button variant="outline" disabled={writing} onClick={() => void submit(true)}>Cancel</Button> : null}</div>
    {loading || running ? <p role="status" className="text-sm">{loading ? 'Loading saved JoyTag result…' : 'Working in the background. You can leave and return.'}</p> : null}
    {error || refreshError ? <p role="alert" className="text-sm text-red-400">{error || refreshError}</p> : null}
    {run ? <div className="space-y-2 border-t border-border pt-3" aria-label="JoyTag result">
      <p className="text-xs text-muted-foreground">{new Date(run.createdAt).toLocaleString()}{run.durationMs !== null ? ` · ${(run.durationMs / 1000).toFixed(2)}s total` : ''}{run.result ? ` · ${(run.result.inferenceMs / 1000).toFixed(2)}s inference · GPU` : ''}</p>
      {run.stale ? <p className="text-sm text-amber-500">The source has changed. Run again to check the current source.</p> : null}
      {run.status === 'failed' ? <p role="alert" className="text-sm text-red-400">{joyTagErrorMessage(run.errorCode)}</p> : null}
      {run.status === 'cancelled' ? <p className="text-sm">Cancelled. No tags were changed.</p> : null}
      {run.status === 'completed' && run.result ? <>
        <p className="text-xs text-muted-foreground">Raw model scores, not calibrated certainty. Filtering does not run the model again.</p>
        <div className="grid grid-cols-2 gap-2">
          <label className="min-w-0 text-sm">Minimum score<select aria-label="JoyTag minimum score" value={threshold} onChange={event => { setThreshold(event.target.value); setLimit(50); }} className="mt-1 min-h-11 w-full rounded border border-border bg-background px-2"><option value="0.4">0.40 · Default</option><option value="0.2">0.20</option><option value="0.1">0.10</option><option value="0">0 · Show all</option><option value="0.6">0.60</option><option value="0.8">0.80</option></select></label>
          <label className="min-w-0 text-sm">Search tags<input aria-label="Search JoyTag tags" value={search} onChange={event => { setSearch(event.target.value); setLimit(50); }} className="mt-1 min-h-11 w-full rounded border border-border bg-background px-2 text-base" /></label>
        </div>
        <p className="text-xs text-muted-foreground">{visible.length} of {scores.length} tags · Highest score first</p>
        {visible.length ? <ul className="divide-y divide-border" aria-label="JoyTag scores">{visible.slice(0,limit).map(item => <li key={item.tag} className="flex items-start justify-between gap-3 py-1 text-sm"><span className="min-w-0 break-words [overflow-wrap:anywhere]">{item.tag}</span><span className="shrink-0 font-mono">{item.score.toFixed(4)}</span></li>)}</ul> : <p className="text-sm">No tags match this filter. Lower the minimum score or clear the search.</p>}
        {visible.length > limit ? <Button variant="outline" onClick={() => setLimit(value => value + 100)}>Show more</Button> : null}
      </> : null}
    </div> : null}
  </div>;
}
