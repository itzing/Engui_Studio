"use client";
import React,{useEffect,useMemo,useState} from 'react';
import Link from 'next/link';
import { workspaceFetchFor } from '@/lib/workspaces/client';
import { canonicalTag,filterQuery,parseTagFilter,type TagFilter } from '@/lib/visualTags/filter';
type Options={bucket?:string;type?:string;favoritesOnly?:boolean;includeLandscape?:boolean;includePortrait?:boolean};
type Feed={id:string;name:string;query:string;optionsJson:string};
export default function MobileTagControls({workspaceId,query,onQuery,options={},onOptions}:{workspaceId:string|null;query:string;onQuery:(q:string)=>void;options?:Options;onOptions?:(o:Options)=>void}){
 const fetcher=useMemo(()=>workspaceFetchFor(workspaceId||''),[workspaceId]);
 const [feeds,setFeeds]=useState<Feed[]>([]),[name,setName]=useState(''),[candidate,setCandidate]=useState(''),[suggestions,setSuggestions]=useState<{name:string;category:string}[]>([]),[error,setError]=useState('');
 const filter=useMemo(()=>{try{return parseTagFilter(query);}catch{return {all:[],any:[],none:[]} as TagFilter;}},[query]);
 useEffect(()=>{let alive=true;if(workspaceId)void fetcher('/api/mobile/tag-feeds').then(r=>r.json()).then(d=>{if(alive)setFeeds(d.feeds||[]);}).catch(()=>undefined);return()=>{alive=false;};},[fetcher,workspaceId]);
 useEffect(()=>{const controller=new AbortController();const timer=setTimeout(()=>{if(candidate.trim())void fetcher('/api/mobile/tag-feeds?suggest='+encodeURIComponent(candidate),{signal:controller.signal}).then(r=>r.json()).then(d=>setSuggestions(d.tags||[])).catch(()=>undefined);else setSuggestions([]);},180);return()=>{clearTimeout(timer);controller.abort();};},[candidate,fetcher]);
 const add=(mode:keyof TagFilter)=>{const tag=canonicalTag(candidate);if(!tag)return;onQuery(filterQuery({...filter,[mode]:[...new Set([...filter[mode],tag])]}));setCandidate('');};
 const selectedFeed=feeds.find(feed=>{
  if(feed.query!==query)return false;
  try {const saved=JSON.parse(feed.optionsJson) as Options;return Object.entries(saved).every(([key,value])=>options[key as keyof Options]===value);}catch{return false;}
 });
 const clear=()=>{onQuery('');setCandidate('');setSuggestions([]);setError('');};
 const save=async()=>{setError('');try{const res=await fetcher('/api/mobile/tag-feeds',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,query,options})});const d=await res.json();if(!res.ok)throw new Error();setFeeds(d.feeds);setName('');}catch{setError('Could not save this feed.');}};
 return <details className="rounded border border-border p-2 text-sm"><summary className="min-h-8 cursor-pointer font-medium">Tag filters & saved feeds</summary><div className="mt-2 space-y-3">
 <select aria-label="Saved tag feed" value={selectedFeed?.id || ''} onChange={e=>{const f=feeds.find(f=>f.id===e.target.value);if(f){try{const nextOptions=JSON.parse(f.optionsJson);onQuery(f.query);onOptions?.(nextOptions);setCandidate('');setSuggestions([]);}catch{setError('Could not load this feed.');}}}} className="min-h-11 w-full rounded border border-border bg-background px-2"><option value="">Load a saved feed…</option>{feeds.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select>
 <label className="block">Find a tag<input aria-label="Find indexed tag" value={candidate} onChange={e=>setCandidate(e.target.value)} className="mt-1 min-h-11 w-full rounded border border-border bg-background px-2 text-base" /></label>
 {!!suggestions.length&&<div className="max-h-40 overflow-auto rounded border border-border">{suggestions.map(t=><button type="button" className="block min-h-10 w-full break-words px-2 text-left" key={t.name} onClick={()=>{setCandidate(t.name);setSuggestions([]);}}>{t.name}</button>)}</div>}
 <div className="flex flex-wrap gap-2">{(['all','any','none'] as const).map(mode=><button type="button" key={mode} disabled={!candidate.trim()} className="min-h-11 rounded border border-border px-3 disabled:opacity-40" onClick={()=>add(mode)}>{mode==='all'?'Require':mode==='any'?'Any of':'Exclude'}</button>)}</div>
 {(['all','any','none'] as const).map(mode=><div key={mode}><span className="text-muted-foreground">{mode==='all'?'All required':mode==='any'?'At least one':'Excluded'}: </span>{filter[mode].map(tag=><button key={tag} type="button" className="m-1 rounded border border-border px-2 py-1" aria-label={'Remove '+mode+' '+tag} onClick={()=>onQuery(filterQuery({...filter,[mode]:filter[mode].filter(t=>t!==tag)}))}>{tag} ×</button>)}</div>)}
 <button type="button" onClick={clear} disabled={!query && !candidate} className="min-h-11 rounded border border-border px-3 disabled:opacity-40">Clear tag filters</button>
 <p className="text-xs text-gray-400">Clearing tag filters does not delete saved feeds or change the media filters.</p>
 <p className="text-xs text-muted-foreground">Exact tags. Items awaiting tagging are excluded from tag-filtered feeds. Use underscores in the search bar; any:a,b means either tag, -a excludes a tag.</p>
 <div className="flex gap-2"><input aria-label="Feed name" placeholder="Feed name" value={name} onChange={e=>setName(e.target.value)} maxLength={80} className="min-h-11 min-w-0 flex-1 rounded border border-border bg-background px-2 text-base"/><button type="button" disabled={!name.trim()} onClick={()=>void save()} className="rounded border border-border px-3 disabled:opacity-40">Save feed</button></div>
 {error&&<p role="alert">{error}</p>}<Link className="inline-block min-h-10 py-2 underline" href="/m/gallery/index">EVA02 queue & indexing</Link>
 </div></details>;
}
