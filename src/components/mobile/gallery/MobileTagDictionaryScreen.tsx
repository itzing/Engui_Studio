"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2, Plus, RefreshCw, Search } from 'lucide-react';
import MobileScreen from '@/components/mobile/MobileScreen';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useStudio } from '@/lib/context/StudioContext';
import { workspaceFetchFor, isWorkspaceAbort } from '@/lib/workspaces/client';
import { TAG_SOURCES, TAG_SOURCE_LABELS, TAG_ERROR_MESSAGES, type TagDefinition, type TagDraft, type TagSource } from '@/lib/tagDictionary/types';

const emptyDraft = (): TagDraft => ({ name: '', description: '', source: 'visual', enabled: true });
type Editor = { id: string | null; revision?: number; draft: TagDraft };
const messageFor = (code: unknown) => typeof code === 'string' && Object.hasOwn(TAG_ERROR_MESSAGES, code)
  ? TAG_ERROR_MESSAGES[code] : TAG_ERROR_MESSAGES.UNAVAILABLE;

export function TagDictionaryEditor({ workspaceId }: { workspaceId: string }) {
  const scopedFetch = useMemo(() => workspaceFetchFor(workspaceId), [workspaceId]);
  const [tags, setTags] = useState<TagDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [editor, setEditor] = useState<Editor | null>(null);
  const mounted = useRef(false);
  const writing = useRef(false);
  const formRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setError(''); setNotice('');
    try {
      const response = await scopedFetch('/api/tag-dictionary', { cache: 'no-store', signal });
      const data = await response.json();
      if (!response.ok || !data.success || !Array.isArray(data.tags)) {
        if (mounted.current) setError(messageFor(data.code));
        return;
      }
      if (mounted.current) { setTags(data.tags); setLoaded(true); setEditor(null); }
    } catch (failure) {
      if (mounted.current && !isWorkspaceAbort(failure)) setError(TAG_ERROR_MESSAGES.UNAVAILABLE);
    } finally { if (mounted.current) setLoading(false); }
  }, [scopedFetch]);

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    void load(controller.signal);
    return () => { mounted.current = false; controller.abort(); };
  }, [load]);

  const visible = tags.filter(tag => (filter === 'all' || tag.enabled === (filter === 'active'))
    && `${tag.name} ${tag.description}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const begin = (tag?: TagDefinition) => {
    setError(''); setNotice('');
    setEditor(tag ? { id: tag.id, revision: tag.revision, draft: { name: tag.name, description: tag.description, source: tag.source, enabled: tag.enabled } }
      : { id: null, draft: emptyDraft() });
    formRef.current?.scrollIntoView?.({ block: 'start' });
  };
  const patchDraft = (patch: Partial<TagDraft>) => setEditor(value => value && ({ ...value, draft: { ...value.draft, ...patch } }));
  const save = async (target: Editor, closeEditor: boolean) => {
    if (writing.current) return;
    writing.current = true; setBusy(true); setError(''); setNotice('');
    try {
      const response = await scopedFetch(target.id ? `/api/tag-dictionary/${encodeURIComponent(target.id)}` : '/api/tag-dictionary', {
        method: target.id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...target.draft, ...(target.id ? { revision: target.revision } : {}) }),
      });
      const data = await response.json();
      if (!mounted.current) return;
      if (!response.ok || !data.success || !data.tag) { setError(messageFor(data.code)); return; }
      const tag = data.tag as TagDefinition;
      setTags(current => [...current.filter(item => item.id !== tag.id), tag].sort((a, b) => a.name.localeCompare(b.name)));
      if (closeEditor) setEditor(null);
      setNotice(target.id ? 'Tag updated.' : 'Tag added.');
    } catch (failure) {
      if (mounted.current && !isWorkspaceAbort(failure)) setError(TAG_ERROR_MESSAGES.UNAVAILABLE);
    } finally { writing.current = false; if (mounted.current) setBusy(false); }
  };

  return <MobileScreen>
    <header className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-3">
      <Link href="/m/gallery" aria-label="Back to gallery" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-muted"><ArrowLeft className="h-5 w-5" /></Link>
      <h1 className="min-w-0 flex-1 text-lg font-semibold">Tag dictionary</h1>
      <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="Reload dictionary" disabled={loading || busy} onClick={() => void load()}><RefreshCw className="h-4 w-4" /></Button>
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 space-y-4">
      <p className="text-sm text-muted-foreground">Define tags for this workspace. Editing the dictionary does not change tags on gallery items.</p>
      {error && <div role="alert" className="rounded-lg border border-red-500/30 p-3 text-sm text-red-400">{error}</div>}
      {notice && <p role="status" className="text-sm text-emerald-500">{notice}</p>}
      {loading && <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />Loading dictionary...</p>}
      <div ref={formRef}>
        {editor ? <form aria-label={editor.id ? 'Edit tag' : 'Add tag'} className="space-y-4 rounded-xl border border-border p-4" onSubmit={event => { event.preventDefault(); void save(editor, true); }}>
          <h2 className="font-medium">{editor.id ? 'Edit tag' : 'Add tag'}</h2>
          <fieldset disabled={busy || loading} className="min-w-0 space-y-4">
            <label className="block space-y-1 text-sm"><span>Name</span><Input value={editor.draft.name} onChange={event => patchDraft({ name: event.target.value })} maxLength={80} required className="text-base" autoComplete="off" /></label>
            <label className="block space-y-1 text-sm"><span>Description (optional)</span><textarea value={editor.draft.description} onChange={event => patchDraft({ description: event.target.value })} maxLength={2000} rows={4} className="w-full resize-y rounded-md border border-border bg-background p-3 text-base" placeholder="Describe when this tag should apply." /></label>
            <label className="block space-y-1 text-sm"><span>Evidence source</span><select value={editor.draft.source} onChange={event => patchDraft({ source: event.target.value as TagSource })} className="min-h-11 w-full rounded-md border border-border bg-background px-2 text-base">{TAG_SOURCES.map(source => <option key={source} value={source}>{TAG_SOURCE_LABELS[source]}</option>)}</select></label>
            <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={editor.draft.enabled} onChange={event => patchDraft({ enabled: event.target.checked })} className="h-5 w-5" />Active</label>
            <p className="text-xs text-muted-foreground">Disabled tags stay in the dictionary and can be enabled again.</p>
            <div className="flex gap-2"><Button type="submit" className="min-h-11 flex-1" disabled={!editor.draft.name.trim()}>{busy ? 'Saving...' : 'Save tag'}</Button><Button type="button" variant="outline" className="min-h-11" onClick={() => setEditor(null)}>Cancel</Button></div>
          </fieldset>
        </form> : <Button className="min-h-11 w-full" disabled={!loaded || loading || busy} onClick={() => begin()}><Plus className="mr-2 h-4 w-4" />Add tag</Button>}
      </div>
      {loaded && <>
        <div className="space-y-2">
          <label className="relative block"><span className="sr-only">Search dictionary</span><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input className="min-h-11 pl-9 text-base" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search dictionary" /></label>
          <label className="block"><span className="sr-only">Tag status</span><select aria-label="Tag status" value={filter} onChange={event => setFilter(event.target.value)} className="min-h-11 w-full rounded-md border border-border bg-background px-2 text-base"><option value="all">All tags</option><option value="active">Active tags</option><option value="disabled">Disabled tags</option></select></label>
        </div>
        <p className="text-xs text-muted-foreground">{tags.length} total · {tags.filter(tag => tag.enabled).length} active</p>
        {!visible.length && <p className="rounded-lg border border-dashed border-border p-5 text-sm text-muted-foreground">{tags.length ? 'No matching tags.' : 'No tags yet. Add your first tag.'}</p>}
        <ul className="space-y-3" aria-label="Tag definitions">{visible.map(tag => <li key={tag.id} className="min-w-0 space-y-2 rounded-xl border border-border p-4">
          <div className="flex items-start gap-2"><h2 className="min-w-0 flex-1 break-words font-medium">{tag.name}</h2><span className="shrink-0 rounded bg-muted px-2 py-1 text-xs">{tag.enabled ? 'Active' : 'Disabled'}</span></div>
          {tag.description && <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{tag.description}</p>}
          <p className="text-xs text-muted-foreground">{TAG_SOURCE_LABELS[tag.source]}</p>
          <div className="flex gap-2"><Button variant="outline" className="min-h-11 flex-1" disabled={busy || loading || !!editor} onClick={() => begin(tag)}>Edit</Button><Button variant="ghost" className="min-h-11 flex-1" disabled={busy || loading || !!editor} onClick={() => void save({ id: tag.id, revision: tag.revision, draft: { name: tag.name, description: tag.description, source: tag.source, enabled: !tag.enabled } }, false)}>{tag.enabled ? 'Disable' : 'Enable'}</Button></div>
        </li>)}</ul>
      </>}
    </div>
  </MobileScreen>;
}

export default function MobileTagDictionaryScreen() {
  const { activeWorkspaceId } = useStudio();
  if (!activeWorkspaceId) return <MobileScreen><p className="p-4">Choose a workspace first.</p></MobileScreen>;
  return <TagDictionaryEditor key={activeWorkspaceId} workspaceId={activeWorkspaceId} />;
}
