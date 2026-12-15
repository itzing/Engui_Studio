'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { workspaceFetchFor } from '@/lib/workspaces/client';
import { insertTagCompletion, submittedTagQuery, tagCompletion, tagSuggestionContext, tagSuggestionParams, type TagSuggestionOptions } from '@/lib/mobile/tagSearch';

type Suggestion = { name: string };
type Lookup = { key: string; items: Suggestion[]; status: 'loading' | 'ready' | 'error' };

export default function MobileGalleryTagSearch({ workspaceId, value, onSearch, options = {} }: {
  workspaceId: string | null;
  value: string;
  options?: TagSuggestionOptions;
  onSearch: (query: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [caret, setCaret] = useState(value.length);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const fetcher = useMemo(() => workspaceFetchFor(workspaceId || ''), [workspaceId]);
  const token = tagCompletion(draft, caret);
  const prefix = token?.prefix || '';
  const suggestionQuery = tagSuggestionParams(prefix, token ? tagSuggestionContext(draft, token) : '', options).toString();
  const requestKey = JSON.stringify([workspaceId, draft, caret, suggestionQuery]);
  const open = !!workspaceId && focused && !dismissed && !!prefix;
  const current = lookup?.key === requestKey ? lookup : null;
  const suggestions = current?.items || [];

  useEffect(() => { setDraft(value); setCaret(value.length); setLookup(null); setHighlighted(-1); }, [value]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    let alive = true;
    setHighlighted(-1);
    setLookup({ key: requestKey, items: [], status: 'loading' });
    const timer = setTimeout(() => {
      void fetcher('/api/mobile/tag-feeds?' + suggestionQuery, { signal: controller.signal })
        .then(async response => {
          if (!response.ok) throw new Error('SUGGESTIONS_UNAVAILABLE');
          const data = await response.json();
          const items: Suggestion[] = Array.isArray(data.tags) ? data.tags.filter((t: unknown): t is Suggestion =>
            typeof t === 'object' && t !== null && 'name' in t && typeof t.name === 'string').slice(0, 20) : [];
          if (alive) setLookup({ key: requestKey, items, status: 'ready' });
        })
        .catch(() => { if (alive) setLookup({ key: requestKey, items: [], status: 'error' }); });
    }, 180);
    return () => { alive = false; clearTimeout(timer); controller.abort(); };
  }, [fetcher, open, suggestionQuery, requestKey]);

  const choose = (name: string) => {
    if (!token) return;
    const next = insertTagCompletion(draft, token, name);
    setDraft(next.text); setCaret(next.caret); setLookup(null); setHighlighted(-1); setDismissed(false);
    inputRef.current?.focus();
    requestAnimationFrame(() => inputRef.current?.setSelectionRange(next.caret, next.caret));
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setDismissed(true); setFocused(false); setHighlighted(-1);
    inputRef.current?.blur();
    onSearch(submittedTagQuery(draft));
  };

  return <form role="search" aria-label="Gallery tag search" className="relative min-w-0 flex-1" onSubmit={submit}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false); }}>
    <Input ref={inputRef} value={draft} role="combobox" aria-label="Search tags" aria-autocomplete="list"
      aria-expanded={open} aria-controls={open ? listId : undefined}
      aria-activedescendant={open && highlighted >= 0 && suggestions[highlighted] ? `${listId}-${highlighted}` : undefined}
      placeholder="Search tags…" enterKeyHint="search" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
      maxLength={2000} className={`min-h-11 text-base sm:text-sm ${draft || value ? 'pr-[5.5rem]' : 'pr-11'}`}
      onFocus={() => { setFocused(true); setDismissed(false); }}
      onSelect={event => setCaret(event.currentTarget.selectionStart ?? draft.length)}
      onChange={event => { setDraft(event.target.value); setCaret(event.target.selectionStart ?? event.target.value.length); setHighlighted(-1); setDismissed(false); }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) { if (event.key === 'Enter') event.preventDefault(); return; }
        if (event.key === 'Escape') { event.preventDefault(); setDismissed(true); setHighlighted(-1); }
        else if (event.key === 'ArrowDown' && suggestions.length) { event.preventDefault(); setDismissed(false); setHighlighted(index => (index + 1) % suggestions.length); }
        else if (event.key === 'ArrowUp' && suggestions.length) { event.preventDefault(); setHighlighted(index => index <= 0 ? suggestions.length - 1 : index - 1); }
        else if (event.key === 'Enter' && open && highlighted >= 0 && suggestions[highlighted]) { event.preventDefault(); choose(suggestions[highlighted].name); }
      }} />
    {!!(draft || value) && <button type="button" aria-label="Clear search" title="Clear tag filters"
      className="absolute right-11 top-0 flex h-11 w-11 items-center justify-center rounded-md text-gray-400 hover:text-foreground focus-visible:ring-2 focus-visible:ring-blue-500"
      onClick={() => {
        setDraft(''); setCaret(0); setLookup(null); setHighlighted(-1); setDismissed(true);
        onSearch('');
      }}><X className="h-5 w-5" /></button>}
    <button type="submit" aria-label="Search" title="Search (all tags)" className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-r-md text-gray-400 hover:text-foreground focus-visible:ring-2 focus-visible:ring-blue-500">
      <Search className="h-5 w-5" />
    </button>
    {open && <div className="absolute inset-x-0 top-full z-50 mt-1 overflow-hidden rounded-md border border-border bg-secondary text-foreground shadow-lg">
      <div id={listId} role="listbox" aria-label="Tag suggestions" className="max-h-52 overflow-y-auto overscroll-contain">
        {suggestions.map((tag, index) => <button key={tag.name} id={`${listId}-${index}`} type="button" role="option" aria-selected={highlighted === index}
          className={`block min-h-11 w-full break-words px-3 py-2 text-left text-sm ${highlighted === index ? 'bg-gray-700 text-white' : 'hover:bg-gray-700'}`}
          onMouseDown={event => event.preventDefault()} onClick={() => choose(tag.name)}>{tag.name}</button>)}
      </div>
      {(!current || current.status === 'loading') && <div role="status" className="flex gap-2 px-3 py-2 text-sm text-gray-400"><Loader2 className="h-4 w-4 animate-spin" />Finding tags…</div>}
      {current?.status === 'ready' && !suggestions.length && <div role="status" className="px-3 py-2 text-sm text-gray-400">No matching tags.</div>}
      {current?.status === 'error' && <div role="status" className="px-3 py-2 text-sm text-gray-400">Suggestions unavailable. You can still search.</div>}
    </div>}
  </form>;
}
