"use client";
import React,{useEffect,useMemo,useState} from 'react';
import Link from 'next/link';
import { useStudio } from '@/lib/context/StudioContext';
import { workspaceFetchFor } from '@/lib/workspaces/client';
export default function MobileGalleryTagStatus({assetId,onEnabled}:{assetId:string;onEnabled?:(enabled:boolean)=>void}){
 const {activeWorkspaceId}=useStudio();const fetcher=useMemo(()=>workspaceFetchFor(activeWorkspaceId||''),[activeWorkspaceId]);
 const [value,setValue]=useState<{status:string;active:boolean;errorCode:string|null;tags:string[]}|null>(null);
 useEffect(()=>{let alive=true;let timer:ReturnType<typeof setTimeout>;setValue(null);onEnabled?.(false);const poll=async()=>{try{const r=await fetcher('/api/mobile/visual-tags?assetId='+encodeURIComponent(assetId));if(!r.ok)throw new Error();const v=await r.json();if(alive){setValue(v);onEnabled?.(v.enabled);if(v.status==='queued'||v.status==='running'||(v.status==='completed'&&!v.active))timer=setTimeout(poll,2500);}}catch{if(alive)timer=setTimeout(poll,5000);}};if(activeWorkspaceId)void poll();return()=>{alive=false;clearTimeout(timer);};},[fetcher,activeWorkspaceId,assetId,onEnabled]);
 if(!value||value.status==='not_indexed')return null;
 return <section className="space-y-2 rounded border border-border p-3 text-sm"><h2 className="font-medium">Search tags · EVA02</h2><p role="status">{value.status==='completed'?(!value.active?'Processed — waiting for index activation.':value.tags.length?`${value.tags.length} indexed tags`:'Tagging complete — no tags above the cutoff.'):value.status==='running'?'Tagging on GPU…':value.status==='queued'?'Waiting for tagging…':'Tagging failed. Retry from the queue.'}</p>{value.errorCode&&<p>{value.errorCode}</p>}<div className="flex flex-wrap gap-1">{value.tags.map(tag=><span className="rounded border border-border px-2 py-1" key={tag}>{tag}</span>)}</div><Link className="inline-block underline" href="/m/gallery/index">Queue & indexing</Link></section>;
}
