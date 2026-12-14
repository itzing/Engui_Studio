import { prisma } from '@/lib/prisma';
import { requireWorkspaceId } from '@/lib/workspaces/context';
import { rows, settings } from './db';
import { parseTagFilter } from './filter';
export type SearchSpec = { where: string; args: unknown[]; workspaceId: string; generationId: string | null; order: string; query: string; revision: number };
export async function searchSpec(input: URLSearchParams): Promise<SearchSpec> {
  const ws=requireWorkspaceId(); const params=new URLSearchParams(input);
  if (params.get('feedId')) {
    const feed=(await rows<{query:string;optionsJson:string}>('SELECT query,optionsJson FROM gallery_tag_feeds WHERE id=? AND workspaceId=?',params.get('feedId'),ws))[0];
    if (!feed) throw new Error('FEED_NOT_FOUND');
    params.set('q',feed.query);
    const options=JSON.parse(feed.optionsJson);
    for (const key of ['bucket','type','favoritesOnly','includeLandscape','includePortrait']) if (options[key]!==undefined && !params.has(key)) params.set(key,String(options[key]));
  }
  const config=await settings(ws);const generationId=config?.enabled?config.activeId:null;
  const parts=['a.workspaceId=?'];const args:unknown[]=[ws];
  if (params.get('onlyTrashed')==='true') parts.push('a.trashed=1');
  else if (params.get('includeTrashed')!=='true') parts.push('a.trashed=0');
  const bucket=params.get('bucket');if (bucket && bucket!=='all') {if (!['common','draft','upscale'].includes(bucket)) throw new Error('INVALID_BUCKET');parts.push('a.bucket=?');args.push(bucket);}
  const types=(params.get('type')||'all').split(',').filter(t=>['image','video','audio'].includes(t));
  if (types.length) {parts.push('a.type IN ('+types.map(()=>'?').join(',')+')');args.push(...types);}
  if (params.get('favoritesOnly')==='true') parts.push('a.favorited=1');
  const portrait=params.get('includePortrait')!=='false',landscape=params.get('includeLandscape')!=='false';
  if (!portrait&&!landscape) parts.push('0');
  else if (portrait!==landscape) {parts.push('a.id IN (SELECT assetId FROM gallery_search_meta WHERE workspaceId=? AND orientation=?)');args.push(ws,portrait?'portrait':'landscape');}
  const query=(params.get('q')||'').trim();const filter=parseTagFilter(query);const hasFilter=Object.values(filter).some(tags=>tags.length);
  if (hasFilter) {
    if (!generationId) parts.push('0');
    else {
      parts.push("EXISTS (SELECT 1 FROM visual_tag_items i WHERE i.assetId=a.id AND i.workspaceId=? AND i.generationId=? AND i.status='completed')");args.push(ws,generationId);
      const names=[...new Set([...filter.all,...filter.any,...filter.none])];
      const terms=await rows<{id:number;normalized:string}>('SELECT id,normalized FROM visual_tag_terms WHERE normalized IN ('+names.map(()=>'?').join(',')+')',...names);
      const ids=new Map(terms.map(t=>[t.normalized,t.id]));
      const condition=(list:number[],negate=false)=>{parts.push('a.id '+(negate?'NOT ':'')+'IN (SELECT assetId FROM visual_asset_tags WHERE workspaceId=? AND generationId=? AND tagId IN ('+list.map(()=>'?').join(',')+'))');args.push(ws,generationId,...list);};
      for (const tag of filter.all) {const id=ids.get(tag);if (id===undefined) parts.push('0');else condition([id]);}
      if (filter.any.length) {const list=filter.any.flatMap(t=>ids.has(t)?[ids.get(t)!]:[]);if (!list.length) parts.push('0');else condition(list);}
      const excluded=filter.none.flatMap(t=>ids.has(t)?[ids.get(t)!]:[]);if(excluded.length) condition(excluded,true);
    }
  }
  const order=params.get('sort')==='oldest'?'a.addedToGalleryAt ASC,a.id ASC':params.get('sort')==='favorites'?'a.favorited DESC,a.addedToGalleryAt DESC,a.id DESC':'a.addedToGalleryAt DESC,a.id DESC';
  return {where:parts.join(' AND '),args,workspaceId:ws,generationId,order,query,revision:Number(config?.revision||0)};
}
export async function hydrate(ids:string[],workspaceId:string,generationId:string|null) {
  if (!ids.length) return [];
  const assets=await prisma.galleryAsset.findMany({where:{workspaceId,id:{in:ids}},select:{id:true,workspaceId:true,type:true,originalUrl:true,previewUrl:true,thumbnailUrl:true,favorited:true,trashed:true,sourceJobId:true,sourceOutputId:true,bucket:true,derivativeStatus:true,enrichmentStatus:true,addedToGalleryAt:true,updatedAt:true}});
  const meta=await rows<{assetId:string;width:number;height:number}>('SELECT assetId,width,height FROM gallery_search_meta WHERE workspaceId=? AND assetId IN ('+ids.map(()=>'?').join(',')+')',workspaceId,...ids);
  const tags=generationId?await rows<{assetId:string;name:string}>('SELECT t.assetId,v.name FROM visual_asset_tags t JOIN visual_tag_terms v ON v.id=t.tagId WHERE t.workspaceId=? AND t.generationId=? AND t.assetId IN ('+ids.map(()=>'?').join(',')+') ORDER BY t.score DESC',workspaceId,generationId,...ids):[];
  const byId=new Map(assets.map(a=>[a.id,a]));return ids.flatMap(id=>{const a=byId.get(id);if (!a) return [];const size=meta.find(m=>m.assetId===id);return [{...a,userTags:[],autoTags:tags.filter(t=>t.assetId===id).map(t=>t.name),prompt:null,promptTemplate:null,resolvedPrompt:null,sourceImagePrompt:null,modelId:null,mediaWidth:size?.width||null,mediaHeight:size?.height||null,aspectRatio:size?.width&&size.height?String(size.width/size.height):null}];});
}
export async function galleryPage(params:URLSearchParams) {
  const spec=await searchSpec(params);const limit=Math.min(100,Math.max(1,Math.floor(Number(params.get('limit'))||24)));let page=Math.max(1,Math.floor(Number(params.get('page'))||1));
  const count=Number((await rows<{n:bigint}>('SELECT COUNT(*) AS n FROM gallery_assets a WHERE '+spec.where,...spec.args))[0].n);
  const focus=params.get('focusAssetId');let absolute=-1;
  if (focus) {
    const found=await rows<{id:string;addedToGalleryAt:unknown}>('SELECT a.id,a.addedToGalleryAt FROM gallery_assets a WHERE '+spec.where+' AND a.id=?',...spec.args,focus);
    if(found[0]) {const op=params.get('sort')==='oldest'?'<':'>';absolute=Number((await rows<{n:bigint}>('SELECT COUNT(*) AS n FROM gallery_assets a WHERE '+spec.where+' AND (a.addedToGalleryAt '+op+' ? OR (a.addedToGalleryAt=? AND a.id '+op+' ?))',...spec.args,found[0].addedToGalleryAt,found[0].addedToGalleryAt,focus))[0].n);page=Math.floor(absolute/limit)+1;}
  }
  const selected=await rows<{id:string}>('SELECT a.id FROM gallery_assets a WHERE '+spec.where+' ORDER BY '+spec.order+' LIMIT ? OFFSET ?',...spec.args,limit,(page-1)*limit);
  return {success:true,assets:await hydrate(selected.map(a=>a.id),spec.workspaceId,spec.generationId),pagination:{page,limit,totalCount:count,hasNextPage:page*limit<count,hasPrevPage:page>1},...(focus?{focus:{assetId:focus,found:absolute>=0,page:absolute>=0?page:null,indexOnPage:absolute>=0?absolute%limit:null,absoluteIndex:absolute>=0?absolute:null}}:{})};
}
