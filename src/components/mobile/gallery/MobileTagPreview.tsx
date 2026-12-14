"use client";
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Loader2, Tags } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useStudio } from '@/lib/context/StudioContext';
import { workspaceFetchFor } from '@/lib/workspaces/client';
import { previewErrorMessage, type TagPreviewView, type TagPreviewCollection, type Verdict } from '@/lib/tagPreview/types';
import { DEFAULT_TAG_MODEL, publicTagModels } from '@/lib/tagPreview/models';

const verdictLabel: Record<Verdict, string> = { yes: 'Matched', no: 'Not matched', unclear: 'Unclear', not_checked: 'Not checked' };
const verdictClass: Record<Verdict, string> = { yes: 'text-emerald-500', no: 'text-muted-foreground', unclear: 'text-amber-500', not_checked: 'text-muted-foreground' };
const isPending = (row: TagPreviewView) => row.status === 'running' || row.status === 'queued';
const matches = (row: TagPreviewView) => row.result?.tags.filter(tag => tag.visual === 'yes' || tag.prompt === 'yes').length || 0;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const readCollection = (data: { models?: TagPreviewCollection['models']; previews?: TagPreviewView[]; preview?: TagPreviewView | null }): TagPreviewCollection => {
  // Retired models must not reappear through older server responses or saved rows.
  const models = publicTagModels().filter(model => !data.models || data.models.some(item => item.id === model.id));
  const available = new Set<string>(models.map(model => model.id));
  return { models, previews: (data.previews || (data.preview ? [data.preview] : [])).filter(row => available.has(row.modelKey)) };
};
// Restore the latest test from persisted metadata, not from a browser-only selection.
const latestTestModels = (collection: TagPreviewCollection) => {
  const available = new Set<string>(collection.models.map(model => model.id));
  const rows = collection.previews.filter(row => available.has(row.modelKey));
  const latest = rows.reduce<TagPreviewView | undefined>((best, row) =>
    !best || row.createdAt > best.createdAt ? row : best, undefined);
  return latest ? rows.filter(row => latest.comparisonId
    ? row.comparisonId === latest.comparisonId : row.id === latest.id).map(row => row.modelKey) : [];
};
export default function MobileTagPreview({ assetId }: { assetId: string }) {
  const { activeWorkspaceId } = useStudio();
  return <Preview key={`${activeWorkspaceId}:${assetId}`} assetId={assetId} workspaceId={activeWorkspaceId || ''} />;
}
function Preview({ assetId, workspaceId }: { assetId: string; workspaceId: string }) {
  const [collection, setCollection] = useState<TagPreviewCollection>({ models: publicTagModels(), previews: [] });
  const [selected, setSelected] = useState<string[]>([DEFAULT_TAG_MODEL]);
  const [resultScope, setResultScope] = useState<'latest' | 'all'>('latest');
  const selectionRestored = useRef(false);
  const [filter, setFilter] = useState<'all' | 'matches' | 'differences'>('matches');
  const [loading, setLoading] = useState(true);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const active = useRef(true); const pending = useRef(false);
  const requestKey = useRef<{ key: string; selection: string } | null>(null);
  const fetcher = useRef(workspaceFetchFor(workspaceId));
  const endpoint = `/api/mobile/tag-previews/${encodeURIComponent(assetId)}`;
  const generation = useRef(0);
  useEffect(() => {
    active.current = true; const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const version = generation.current; let delay = 10000;
      try {
        const response = await fetcher.current(endpoint, { signal: controller.signal, cache: 'no-store' }); const data = await response.json();
        if (!active.current || version !== generation.current) return;
        if (!response.ok || !data.success) { setRefreshError(previewErrorMessage(data.code)); return; }
        const next = readCollection(data); setCollection(next); setRefreshError('');
        if (!selectionRestored.current) {
          selectionRestored.current = true;
          const restored = latestTestModels(next);
          if (restored.length) setSelected(restored);
        }
        if (next.previews.some(isPending)) delay = 2500;
      } catch { if (!controller.signal.aborted && active.current) setRefreshError('Could not refresh the test. Reconnecting…'); }
      finally { if (active.current) { setLoading(false); timer = setTimeout(poll, delay); } }
    };
    void poll();
    return () => { active.current = false; controller.abort(); clearTimeout(timer); };
  }, [endpoint]);
  const runningRow = collection.previews.find(isPending);
  const run = async (cancel = false) => {
    if (pending.current || (!cancel && !selected.length)) return;
    pending.current = true; setWriting(true); setError(''); generation.current++;
    const signature = selected.slice().sort().join(',');
    if (!cancel) {
      setFilter('all');
      if (!requestKey.current || requestKey.current.selection !== signature) requestKey.current = { key: crypto.randomUUID(), selection: signature };
    }
    try {
      const response = await fetcher.current(endpoint, { method: cancel ? 'DELETE' : 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cancel ? { id: runningRow?.id } : { requestKey: requestKey.current!.key, modelIds: selected }) });
      const data = await response.json();
      if (!active.current) return;
      if (!response.ok || !data.success) { setError(previewErrorMessage(data.code)); return; }
      generation.current++; setCollection(readCollection(data)); requestKey.current = null;
      if (!cancel) setResultScope('latest');
    } catch { if (active.current) setError('Connection lost. Retry safely or wait for the test status.'); }
    finally { pending.current = false; if (active.current) setWriting(false); }
  };
  const latestIds = latestTestModels(collection);
  const resultIds = resultScope === 'latest' ? latestIds : collection.previews.map(row => row.modelKey);
  const models = collection.models.filter(model => resultIds.includes(model.id));
  const rows = models.map(model => collection.previews.find(row => row.modelKey === model.id));
  const completed = rows.filter((row): row is TagPreviewView => !!row?.result && row.status === 'completed');
  const incompatible = completed.some(row => row.stale) || new Set(completed.map(row => row.inputFingerprint)).size > 1;
  const canCompare = completed.length >= 2 && !incompatible;
  const tags = Array.from(new Map(completed.flatMap(row => row.result!.tags.map(tag => [tag.id, tag] as const))).values());
  const decisions = (id: string) => rows.map(row => row?.status === 'completed' ? row.result?.tags.find(tag => tag.id === id) : undefined);
  const differs = (id: string) => canCompare && new Set(decisions(id).filter(Boolean).map(tag => `${tag!.visual}/${tag!.prompt}`)).size > 1;
  const effectiveFilter = filter === 'differences' && !canCompare ? 'all' : filter;
  const visible = tags.filter(tag => effectiveFilter === 'all' || (effectiveFilter === 'differences' ? differs(tag.id) : decisions(tag.id).some(value => value?.visual === 'yes' || value?.prompt === 'yes')));
  const toggle = (id: string) => { selectionRestored.current = true; setSelected(value => value.includes(id) ? value.filter(item => item !== id) : [...value, id]); };
  const runLabel = selected.length > 1 ? `Compare selected (${selected.length})` : collection.previews.some(row => selected.includes(row.modelKey)) ? 'Test again' : 'Test tags';
  return <section className="space-y-3 rounded-lg border border-border p-3" aria-label="Tag recognition preview">
    <div><h2 className="font-medium">Test tags</h2><p className="text-xs text-muted-foreground">Preview only. Existing tags will not change. Video tests use the cover, not the video.</p></div>
    <fieldset className="space-y-2" disabled={writing || loading}>
      <legend className="mb-2 text-sm font-medium">Models to test</legend>
      {collection.models.map(model => <label key={model.id} className="flex min-h-10 items-center gap-2 rounded border border-border px-2 text-sm">
        <input type="checkbox" checked={selected.includes(model.id)} onChange={() => toggle(model.id)} />{model.label}
      </label>)}
      <button type="button" className="text-sm underline" onClick={() => { selectionRestored.current = true; setSelected(selected.length === collection.models.length ? [DEFAULT_TAG_MODEL] : collection.models.map(model => model.id)); }}>{selected.length === collection.models.length ? 'Select current model only' : 'Select all models'}</button>
    </fieldset>
    <div className="flex flex-wrap gap-2">
      <Button type="button" onClick={() => void run()} disabled={loading || writing || !!runningRow || !workspaceId || !selected.length}><Tags className="mr-2 h-4 w-4" />{runningRow ? 'Testing…' : runLabel}</Button>
      {runningRow ? <Button type="button" variant="outline" disabled={writing} onClick={() => void run(true)}>Cancel test</Button> : null}
      <Link href="/m/gallery/tags" className="self-center text-sm underline">Tag dictionary</Link>
    </div>
    <p className="text-xs text-muted-foreground">Models run one at a time. Results are saved separately for each model.</p>
    {selected.includes('qwen3-vl-32b-runpod') ? <p className="text-xs text-muted-foreground">RunPod is billed while its worker is active, including startup. Local models remain available.</p> : null}
    {loading || runningRow ? <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />{loading ? 'Loading test status…' : 'Testing the selected models. You can leave and return.'}</p> : null}
    {error || refreshError ? <p role="alert" className="text-sm text-red-400">{error || refreshError}</p> : null}
    <div className="space-y-2" aria-label="Saved tag results">
      <h3 className="text-sm font-medium">Saved results</h3>
      <p className="text-xs text-muted-foreground">Model selection above is for the next test. Saved results stay visible. Only the latest test per model is retained.</p>
      {collection.previews.length ? <label className="flex items-center gap-2 text-sm">View
        <select aria-label="Saved results scope" value={resultScope} onChange={event => setResultScope(event.target.value as typeof resultScope)} className="min-h-10 rounded border border-border bg-background px-2">
          <option value="latest">Latest test ({latestIds.length} models)</option>
          <option value="all">All saved models</option>
        </select>
      </label> : !loading ? <p className="text-sm">No saved tests yet.</p> : null}
      {models.map((model, index) => {
        const row = rows[index];
        return <div key={model.id} className="rounded border border-border p-2 text-sm" aria-label={`${model.label} status`}>
          <p className="font-medium">{model.label}</p>
          <p>{!row ? 'Not tested' : row.status === 'completed' ? `${matches(row)} matched tags` : row.status === 'queued' ? 'Queued' : row.status === 'running' ? 'Testing…' : row.status === 'cancelled' ? 'Test cancelled. No tags were changed.' : 'Test failed'}</p>
          {row?.status === 'failed' ? <p role="alert" className="text-red-400">{previewErrorMessage(row.errorCode)} <span className="font-mono">({row.errorCode})</span></p> : null}
          {row?.stale ? <p className="text-amber-500">The dictionary, source or model changed since this test. Run a new test.</p> : null}
          {row?.result && !row.result.promptAvailable ? <p>No saved prompt. Prompt evidence was not checked.</p> : null}
          {row ? <p className="text-xs text-muted-foreground">{new Date(row.createdAt).toLocaleString()}{row.durationMs !== null ? ` · Total ${seconds(row.durationMs)}` : ''}{row.loadMs !== null ? ` · Model setup ${seconds(row.loadMs)}` : ''}</p> : null}
        </div>;
      })}
    </div>
    {incompatible ? <p className="text-sm text-amber-500">These results are outdated or use different inputs. Select these models above and run a new comparison before judging differences.</p> : null}
    {completed.length ? <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm">Show
        <select aria-label="Filter tag decisions" value={effectiveFilter} onChange={event => setFilter(event.target.value as typeof filter)} className="min-h-10 rounded border border-border bg-background px-2">
          <option value="matches">Matches from any model</option><option value="all">All decisions</option><option value="differences" disabled={!canCompare}>Differences only</option>
        </select>
      </label>
      <p className="text-xs text-muted-foreground">{visible.length} tags shown. Differences compare image and prompt decisions separately.</p>
      {!visible.length ? <p className="text-sm">{effectiveFilter === 'differences' ? 'No differences between the completed, comparable results.' : 'No tags matched.'}</p> : null}
      {visible.map(tag => <div key={tag.id} className="space-y-2 rounded border border-border p-2 text-sm">
        <p className="break-words font-medium">{tag.name}{differs(tag.id) ? <span className="ml-2 text-xs text-amber-500">Different</span> : null}</p>
        <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)] gap-1 text-xs text-muted-foreground"><span>Model</span><span>{completed[0]?.result?.mediaKind === 'video' ? 'Cover' : 'Image'}</span><span>Prompt</span></div>
        {models.map((model, index) => {
          const row = rows[index]; const decision = row?.status === 'completed' ? row.result?.tags.find(item => item.id === tag.id) : undefined;
          const missing = !row ? 'Not tested' : row.status === 'queued' ? 'Queued' : row.status === 'running' ? 'Testing…' : row.status === 'failed' ? 'Failed' : row.status === 'cancelled' ? 'Cancelled' : 'Not in result';
          return <div key={model.id} className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)] gap-1 text-xs" aria-label={`${tag.name}: ${model.label}`}>
            <span className="break-words">{model.shortLabel}{row?.stale ? ' (outdated)' : ''}</span>
            <span className={decision ? verdictClass[decision.visual] : 'text-muted-foreground'}>{decision ? verdictLabel[decision.visual] : missing}</span>
            <span className={decision ? verdictClass[decision.prompt] : 'text-muted-foreground'}>{decision ? verdictLabel[decision.prompt] : missing}</span>
          </div>;
        })}
      </div>)}
      <p className="text-xs text-muted-foreground">Prompt matches describe intended content, not visual confirmation. Unclear is not a match. Missing or failed tests are not negative decisions.</p>
    </div> : null}
  </section>;
}
