import { requireWorkspaceId } from '@/lib/workspaces/context';
import { rows, settings } from '@/lib/visualTags/db';
import { NextRequest,NextResponse } from 'next/server';
import { withWorkspaceRoute } from '@/lib/workspaces/route';
import { getIndexStatus,startGeneration,controlIndex } from '@/lib/visualTags/server';
import { stopVisualIndexModel } from '@/lib/visualTags/worker';
export const dynamic='force-dynamic';
export const GET=withWorkspaceRoute(async(request:NextRequest)=>{
 const assetId=new URL(request.url).searchParams.get('assetId');
 if(assetId){const ws=requireWorkspaceId();const cfg=await settings(ws);const gen=cfg?.enabled?(cfg.activeId||cfg.buildingId):null;
 const item=gen?(await rows<{status:string;errorCode:string|null}>("SELECT i.status,i.errorCode FROM visual_tag_items i JOIN gallery_assets a ON a.id=i.assetId AND a.workspaceId=i.workspaceId WHERE i.assetId=? AND i.workspaceId=? AND i.generationId=? AND a.trashed=0",assetId,ws,gen))[0]:null;
 const tags=item?.status==='completed'&&gen===cfg?.activeId?await rows<{name:string}>("SELECT t.name FROM visual_asset_tags a JOIN visual_tag_terms t ON t.id=a.tagId WHERE a.workspaceId=? AND a.generationId=? AND a.assetId=? ORDER BY a.score DESC",ws,gen,assetId):[];
 return NextResponse.json({success:true,enabled:!!cfg?.enabled,active:gen===cfg?.activeId,status:item?.status||'not_indexed',errorCode:item?.errorCode||null,tags:tags.map(t=>t.name)},{headers:{'Cache-Control':'private, no-store'}});}
 return NextResponse.json({success:true,...await getIndexStatus()},{headers:{'Cache-Control':'private, no-store'}});
});
export const POST=withWorkspaceRoute(async(request:NextRequest)=>{try{
 const body=await request.json();
 if(body.action==='start') await startGeneration(body.threshold);
 else {await controlIndex(body.action);if(['pause','cancel','rollback'].includes(body.action))stopVisualIndexModel(requireWorkspaceId());}
 return NextResponse.json({success:true,...await getIndexStatus()});
}catch{return NextResponse.json({success:false,error:'Could not update tagging. Refresh and retry.'},{status:400});}});
