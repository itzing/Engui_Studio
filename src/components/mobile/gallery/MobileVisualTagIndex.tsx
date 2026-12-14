"use client";
import React,{useEffect,useMemo,useState} from 'react';
import Link from 'next/link';
import { useStudio } from '@/lib/context/StudioContext';
import { workspaceFetchFor } from '@/lib/workspaces/client';
import MobileScreen from '@/components/mobile/MobileScreen';
type Status={config:{activeId:string|null;buildingId:string|null;enabled:boolean}|null;generations:{id:string;status:string;threshold:number;createdAt:number;counts:Record<string,number>}[]};
export default function MobileVisualTagIndex(){
 const {activeWorkspaceId}=useStudio();const fetcher=useMemo(()=>workspaceFetchFor(activeWorkspaceId||''),[activeWorkspaceId]);
 const [status,setStatus]=useState<Status|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[threshold,setThreshold]=useState('0.5296');
 useEffect(()=>{let alive=true;const poll=async()=>{try{const r=await fetcher('/api/mobile/visual-tags',{cache:'no-store'});const d=await r.json();if(!r.ok)throw new Error();if(alive){setStatus(d);setError('');}}catch{if(alive)setError('Could not refresh indexing status.');}};if(activeWorkspaceId)void poll();const timer=setInterval(poll,2500);return()=>{alive=false;clearInterval(timer);};},[fetcher,activeWorkspaceId]);
 const act=async(action:string)=>{if((action==='start'||action==='rollback')&&!window.confirm(action==='start'?'Build a new EVA02 tag index for all non-trashed images and videos in this workspace? Old tags are replaced only after success.':'Restore the archived tags and stop automatic indexing?'))return;setBusy(true);setError('');try{const r=await fetcher('/api/mobile/visual-tags',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,threshold:Number(threshold)})});const d=await r.json();if(!r.ok)throw new Error();setStatus(d);}catch{setError('Could not update indexing. Refresh and retry.');}finally{setBusy(false);}};
 const current=status?.generations.find(g=>g.id===(status.config?.buildingId||status.config?.activeId));
 return <MobileScreen><div className="space-y-4 overflow-auto p-4"><Link href="/m/gallery" className="underline">← Gallery</Link><h1 className="text-xl font-semibold">EVA02 gallery index</h1><p className="text-sm text-muted-foreground">Images use the original image; videos use the cover. Local GPU only. New gallery items are queued automatically when indexing is enabled.</p>
 {error&&<p role="alert" className="text-red-400">{error}</p>}
 <p role="status">{status?.config?.enabled?(status.config.activeId?'Visual tag search is active.':'Building a replacement. Existing tags remain active.'):'Automatic indexing is not enabled.'}</p>
 {current&&<section className="space-y-2 rounded border border-border p-3"><h2 className="font-medium">{current.status} · cutoff {current.threshold}</h2><p>{current.counts.completed||0} completed · {current.counts.queued||0} queued · {current.counts.running||0} running · {current.counts.failed||0} failed</p><p className="text-xs text-muted-foreground">Errors block first activation. Completed results are retained across pause, retry and restart.</p><div className="flex flex-wrap gap-2">{['pause','resume','retry',...(status?.config?.buildingId?['cancel']:[])].map(a=><button key={a} onClick={()=>void act(a)} disabled={busy} className="min-h-11 rounded border border-border px-3 capitalize">{a==='retry'?'Retry failed':a}</button>)}</div></section>}
 <label className="block text-sm">Score cutoff<input aria-label="Index score cutoff" type="number" min="0.01" max="1" step="0.01" value={threshold} onChange={e=>setThreshold(e.target.value)} className="ml-2 min-h-11 w-28 rounded border border-border bg-background px-2 text-base"/></label>
 <button onClick={()=>void act('start')} disabled={busy||!!status?.config?.buildingId} className="min-h-11 rounded border border-border px-3">{status?.config?.activeId?'Rebuild index':'Start gallery indexing'}</button>
 {status?.config?.activeId&&<button onClick={()=>void act('rollback')} disabled={busy} className="ml-2 min-h-11 rounded border border-border px-3">Restore old tags</button>}
 <p className="text-xs text-muted-foreground">The selected cutoff applies to this generation. Saved per-image scores are kept separately from the searchable tag index. Scores are not calibrated certainty.</p></div></MobileScreen>;
}
