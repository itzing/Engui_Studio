import { randomUUID,createHash } from 'node:crypto';
import { rows } from './db';
import { searchSpec,hydrate } from './search';
type Manifest={ids:string[];counts:{videos:number;images:number;total:number};expires:number;scope:string};
const global=globalThis as typeof globalThis & { visualFeedManifests?:Map<string,Manifest> };
const cache=global.visualFeedManifests??=new Map<string,Manifest>();
function shuffle(ids:string[],seed:string){let n=createHash('sha256').update(seed).digest().readUInt32LE(0);for(let i=ids.length-1;i>0;i--){n^=n<<13;n^=n>>>17;n^=n<<5;const j=(n>>>0)%(i+1);[ids[i],ids[j]]=[ids[j],ids[i]];}}
export async function feedWindow(input:URLSearchParams){
 const params=new URLSearchParams(input);const types=[...(params.get('includeVideos')!=='false'?['video']:[]),...(params.get('includeImages')==='true'?['image']:[])];
 params.set('type',types.join(','));const spec=await searchSpec(params);if(!types.length)spec.where+=' AND 0';
 const source=params.get('source')==='shuffle'?'shuffle':'galleryOrder';const mode=params.get('mode')==='flow'?'flow':'carousel';
 const seed=(params.get('seed')||randomUUID()).slice(0,100);
 const scope=createHash('sha256').update(JSON.stringify([spec.workspaceId,spec.generationId,spec.where,spec.args,spec.order,source])).digest('hex');
 const key=scope+':'+seed;let manifest=cache.get(key);
 if(!manifest||manifest.expires<Date.now()){
  const selected=await rows<{id:string;type:string}>('SELECT a.id,a.type FROM gallery_assets a WHERE '+spec.where+' ORDER BY '+spec.order,...spec.args);
  const ids=selected.map(a=>a.id);if(source==='shuffle')shuffle(ids,seed);
  manifest={ids,counts:{videos:selected.filter(a=>a.type==='video').length,images:selected.filter(a=>a.type==='image').length,total:ids.length},expires:Date.now()+10*60*1000,scope};
  for(const [k,v] of cache)if(v.expires<Date.now())cache.delete(k);
  while(cache.size>=8||([...cache.values()].reduce((n,v)=>n+v.ids.length,0)+ids.length>500000&&cache.size))cache.delete(cache.keys().next().value!);
  cache.set(key,manifest);
 }
 const direction=params.get('direction')||'around';const requestedCursor=Number(params.get('cursor'));const cursor=Number.isFinite(requestedCursor)?Math.max(0,Math.floor(requestedCursor)):0;
 let anchor=direction==='after'?cursor+1:direction==='before'?Math.max(0,cursor-1):Math.max(0,manifest.ids.indexOf(params.get('anchorAssetId')||''));
 if(mode==='flow'&&direction==='around')anchor=0;
 const before=mode==='flow'?0:Math.min(50,Math.max(0,Number(params.get('before'))||0));const after=mode==='flow'?63:Math.min(50,Math.max(0,Number(params.get('after'))||8));
 const start=direction==='before'?Math.max(0,anchor-before+1):Math.max(0,anchor-before);const end=Math.min(manifest.ids.length,anchor+after+1);
 const slice=manifest.ids.slice(start,end);
 // Recheck current tag/visibility predicates; cached IDs never bypass ownership or Trash changes.
 const visible=slice.length?await rows<{id:string}>('SELECT a.id FROM gallery_assets a WHERE '+spec.where+' AND a.id IN ('+slice.map(()=>'?').join(',')+')',...spec.args,...slice):[];
 const allowed=new Set(visible.map(a=>a.id));const assets=await hydrate(slice.filter(id=>allowed.has(id)),spec.workspaceId,spec.generationId);
 const positions=new Map(slice.map((id,i)=>[id,start+i]));
 const entries=assets.map(full=>{const asset={...full,autoTags:[],userTags:[]};return {...(asset.type==='video'?{kind:'video' as const,id:asset.id,asset}:{kind:'images' as const,id:asset.id,images:[asset],aspectRatio:asset.mediaWidth&&asset.mediaHeight?asset.mediaWidth/asset.mediaHeight:1}),feedCursor:positions.get(asset.id)};});
 const relative=assets.findIndex(a=>a.id===manifest!.ids[anchor]);const offset=Math.max(0,relative);
 return {success:true,source,mode,seed,previous:entries.slice(0,offset),current:entries[offset]||null,next:entries.slice(offset+1),counts:manifest.counts,pagination:{totalCount:manifest.ids.length,anchorIndex:entries.length?anchor:null,hasBefore:start>0,hasAfter:end<manifest.ids.length,beforeCursor:start>0?start:null,afterCursor:end<manifest.ids.length?end-1:null}};
}
