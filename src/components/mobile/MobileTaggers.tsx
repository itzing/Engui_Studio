"use client";
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStudio } from '@/lib/context/StudioContext';
import { workspaceFetchFor } from '@/lib/workspaces/client';
import { TAGGERS, tagger, taggerErrorMessage, pendingTagger, type TaggerView, type TaggerKey } from '@/lib/taggers/types';
import { comparisonRows } from '@/lib/taggers/compare';
import { Button } from '@/components/ui/button';
type Props = { kind: 'gallery' | 'jobs'; targetId: string; outputs?: { outputId: string; type: string }[] };
export default function MobileTaggers(props: Props) {
  const { activeWorkspaceId } = useStudio();
  return <Target key={`${activeWorkspaceId}:${props.kind}:${props.targetId}`} {...props} workspaceId={activeWorkspaceId || ''} />;
}
function Target({ kind, targetId, outputs = [], workspaceId }: Props & { workspaceId: string }) {
  const [selected, setSelected] = useState(outputs[0]?.outputId || '');
  const outputId = kind === 'jobs' ? (outputs.find(output => output.outputId === selected)?.outputId || outputs[0]?.outputId || '') : '';
  return <section className="min-w-0 space-y-3 rounded-lg border border-border p-3" aria-label="Taggers">
    <div><h2 className="font-medium">Taggers · Local GPU</h2><p className="text-xs text-muted-foreground">Built-in tags for this image or video cover. Your tag dictionary is not used. Asset tags will not change.</p></div>
    {outputs.length > 1 ? <label className="block text-sm">Output<select aria-label="Tagger output" value={outputId} onChange={event => setSelected(event.target.value)} className="mt-1 min-h-11 w-full rounded border border-border bg-background px-2">{outputs.map((output, i) => <option key={output.outputId} value={output.outputId}>Output {i + 1} · {output.type}</option>)}</select></label> : null}
    <Result key={outputId} kind={kind} targetId={targetId} outputId={outputId} workspaceId={workspaceId} />
  </section>;
}
function Result({ kind, targetId, outputId, workspaceId }: { kind: 'gallery' | 'jobs'; targetId: string; outputId: string; workspaceId: string }) {
  const [run, setRun] = useState<TaggerView | null>(null);
  const [models, setModels] = useState<TaggerKey[]>(['eva02', 'swinv2']);
  const [loading, setLoading] = useState(true), [writing, setWriting] = useState(false);
  const [error, setError] = useState(''), [refreshError, setRefreshError] = useState('');
  const [thresholds, setThresholds] = useState<Record<TaggerKey, number>>({ eva02: 0.5296, swinv2: 0.2653 });
  const [search, setSearch] = useState(''), [mode, setMode] = useState('matched'), [limit, setLimit] = useState(50);
  const mounted = useRef(true), busy = useRef(false), generation = useRef(0), requestKey = useRef<string | null>(null);
  const fetcher = useRef(workspaceFetchFor(workspaceId));
  const endpoint = `/api/mobile/taggers/${kind}/${encodeURIComponent(targetId)}${outputId ? '?outputId=' + encodeURIComponent(outputId) : ''}`;
  useEffect(() => {
    mounted.current = true; const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const version = generation.current; let delay = 10000;
      try {
        const response = await fetcher.current(endpoint, { signal: controller.signal, cache: 'no-store' }); const data = await response.json();
        if (!mounted.current || version !== generation.current) return;
        if (!response.ok || !data.success) { setRefreshError(taggerErrorMessage(data.code)); return; }
        setRun(data.run); setRefreshError('');
        if (data.run && pendingTagger(data.run.status)) delay = 750;
      } catch { if (!controller.signal.aborted) setRefreshError('Could not refresh taggers. Reconnecting…'); }
      finally { if (mounted.current && !controller.signal.aborted) { setLoading(false); timer = setTimeout(poll, delay); } }
    };
    void poll(); return () => { mounted.current = false; controller.abort(); clearTimeout(timer); };
  }, [endpoint, writing]);
  const running = !!run && pendingTagger(run.status);
  const submit = async (cancel = false) => {
    if (busy.current || (cancel && !run)) return;
    busy.current = true; setWriting(true); setError(''); generation.current++;
    if (!cancel && !requestKey.current) requestKey.current = crypto.randomUUID();
    try {
      const response = await fetcher.current(endpoint, { method: cancel ? 'DELETE' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cancel ? { id: run!.id } : { requestKey: requestKey.current, models }) });
      const data = await response.json(); if (!mounted.current) return;
      if (!response.ok || !data.success) { setError(taggerErrorMessage(data.code)); return; }
      generation.current++; setRun(data.run); requestKey.current = null; setLimit(50);
    } catch { if (mounted.current) setError('Connection lost. Retry safely or wait for the saved status.'); }
    finally { busy.current = false; if (mounted.current) setWriting(false); }
  };
  const rows = useMemo(() => comparisonRows(run?.models || [], thresholds), [run, thresholds]);
  const visible = useMemo(() => rows.filter(row => row.tag.toLowerCase().includes(search.toLowerCase()) && (mode === 'all' || (mode === 'differences' ? row.disagreement : row.matched))), [rows, search, mode]);
  return <div className="space-y-3">
    <fieldset disabled={writing || running} className="space-y-1">
      <legend className="text-sm">Models to run</legend>
      <div className="flex flex-wrap gap-2">{TAGGERS.map(model => <label key={model.key} className="flex min-h-11 items-center gap-2 rounded border border-border px-3 text-sm"><input type="checkbox" checked={models.includes(model.key)} onChange={event => { setModels(current => event.target.checked ? [...current, model.key] : current.filter(key => key !== model.key)); requestKey.current = null; }} />{model.name}</label>)}</div>
    </fieldset>
    <div className="flex flex-wrap gap-2"><Button onClick={() => void submit()} disabled={loading || writing || running || !workspaceId || !models.length}>Run taggers</Button>{running ? <Button variant="outline" disabled={writing} onClick={() => void submit(true)}>Cancel</Button> : null}</div>
    {loading || running ? <p role="status" className="text-sm">{loading ? 'Loading saved tagger results…' : 'Working in the background. You can leave and return.'}</p> : null}
    {error || refreshError ? <p role="alert" className="text-sm text-red-400">{error || refreshError}</p> : null}
    {run ? <div className="space-y-3 border-t border-border pt-3" aria-label="Tagger results">
      <h3 className="text-sm font-medium">Last run</h3>
      {!run.models.length ? <p className="text-sm">This run used retired taggers. Run the selected models to compare.</p> : null}
      <p className="text-xs text-muted-foreground">{new Date(run.createdAt).toLocaleString()}{run.durationMs !== null ? ` · ${(run.durationMs / 1000).toFixed(2)}s total` : ''}</p>
      {run.stale ? <p className="text-sm text-amber-500">The source has changed. Run again to check the current source.</p> : null}
      {run.status === 'cancelled' ? <p className="text-sm">Cancelled. Completed model results are kept. No tags were changed.</p> : null}
      {run.models.map(model => <div key={model.modelKey} className="rounded border border-border p-2 text-sm" aria-label={`${tagger(model.modelKey)?.name} status`}>
        <span className="font-medium">{tagger(model.modelKey)?.name}</span> · {model.status}
        {model.durationMs !== null ? ` · ${(model.durationMs / 1000).toFixed(2)}s` : ''}
        {model.result ? <p className="text-xs text-muted-foreground">{model.result.scores.length} scores · {(model.result.inferenceMs / 1000).toFixed(2)}s inference · GPU</p> : null}
        {model.status === 'failed' ? <p role="alert" className="text-red-400">{taggerErrorMessage(model.errorCode)}</p> : null}
      </div>)}
      {run.models.some(model => model.result) ? <>
        <p className="text-xs text-muted-foreground">Scores are not calibrated certainty or directly comparable between models. Each model has its own cutoff. Filters do not run inference again.</p>
        <div className="grid grid-cols-2 gap-2">
          {run.models.filter(model => model.result).map(model => <label className="min-w-0 text-sm" key={model.modelKey}>{tagger(model.modelKey)?.name} cutoff
            <select aria-label={`${tagger(model.modelKey)?.name} cutoff`} value={thresholds[model.modelKey]} onChange={event => { setThresholds(current => ({ ...current, [model.modelKey]: Number(event.target.value) })); setLimit(50); }} className="mt-1 min-h-11 w-full rounded border border-border bg-background px-2">
              {[...new Set([tagger(model.modelKey)!.threshold, 0, 0.1, 0.2, 0.4, 0.6, 0.8])].sort((a,b) => a-b).map(value => <option value={value} key={value}>{Number.isInteger(value * 100) ? value.toFixed(2) : value.toFixed(4)}{value === tagger(model.modelKey)!.threshold ? ' · Default' : ''}</option>)}
            </select>
          </label>)}
          <label className="min-w-0 text-sm">Show<select aria-label="Tagger comparison filter" value={mode} onChange={event => { setMode(event.target.value); setLimit(50); }} className="mt-1 min-h-11 w-full rounded border border-border bg-background px-2"><option value="matched">Matched by any</option><option value="differences">Disagreements</option><option value="all">All scores</option></select></label>
          <label className="min-w-0 text-sm">Search tags<input aria-label="Search tagger tags" value={search} onChange={event => { setSearch(event.target.value); setLimit(50); }} className="mt-1 min-h-11 w-full rounded border border-border bg-background px-2 text-base" /></label>
        </div>
        <p className="text-xs text-muted-foreground">{visible.length} of {rows.length} tags · Saved results stay visible when changing models to run.</p>
        {mode === 'differences' ? <p className="text-xs text-muted-foreground">Only shared tags with different cutoff decisions. Missing vocabulary entries are not negative predictions.</p> : null}
        <ul className="space-y-2" aria-label="Tagger scores">{visible.slice(0,limit).map(row => <li key={row.tag} className="rounded border border-border p-2 text-sm">
          <div className="break-words font-medium [overflow-wrap:anywhere]">{row.tag}</div>
          <div className="mt-1 grid grid-cols-2 gap-2">{run.models.map(model => {
            const cell = row.values[model.modelKey];
            return <div className="min-w-0 text-xs" key={model.modelKey}><div className="text-muted-foreground">{tagger(model.modelKey)?.name}</div>{!model.result ? <span>{model.status === 'failed' ? 'Failed' : model.status === 'cancelled' ? 'Cancelled' : 'Not ready'}</span> : !cell ? <span className="text-muted-foreground">Not in vocabulary</span> : <><span className={cell.matched ? 'font-mono text-emerald-500' : 'font-mono'}>{cell.score.toFixed(4)} · {cell.matched ? 'Matched' : 'Below cutoff'}</span>{cell.category && cell.category !== 'general' ? <div className="text-muted-foreground">{cell.category}</div> : null}</>}</div>;
          })}</div>
        </li>)}</ul>
        {!visible.length ? <p className="text-sm">No tags match this filter. Try All scores or clear the search.</p> : null}
        {visible.length > limit ? <Button variant="outline" onClick={() => setLimit(value => value + 100)}>Show more</Button> : null}
      </> : null}
    </div> : null}
  </div>;
}
