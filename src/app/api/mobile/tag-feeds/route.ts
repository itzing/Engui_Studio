import { NextRequest,NextResponse } from 'next/server';
import { withWorkspaceRoute } from '@/lib/workspaces/route';
import { requireWorkspaceId } from '@/lib/workspaces/context';
import { rows,exec } from '@/lib/visualTags/db';
import { listFeeds,saveFeed } from '@/lib/visualTags/server';
export const dynamic='force-dynamic';
export const GET=withWorkspaceRoute(async(request:NextRequest)=>{
 const params=new URL(request.url).searchParams;
 if(params.has('suggest')) {const prefix=(params.get('suggest')||'').trim().toLowerCase().replace(/\s+/g,'_').slice(0,100);const tags=prefix?await rows('SELECT name,category FROM visual_tag_terms WHERE normalized>=? AND normalized<? ORDER BY normalized LIMIT 20',prefix,prefix+'\uffff'):[];return NextResponse.json({success:true,tags},{headers:{'Cache-Control':'no-store'}});}
 return NextResponse.json({success:true,feeds:await listFeeds()},{headers:{'Cache-Control':'no-store'}});
});
export const POST=withWorkspaceRoute(async(request:NextRequest)=>{try{const id=await saveFeed(await request.json());return NextResponse.json({success:true,id,feeds:await listFeeds()});}catch{return NextResponse.json({success:false,error:'Invalid feed settings.'},{status:400});}});
export const DELETE=withWorkspaceRoute(async(request:NextRequest)=>{const body=await request.json();if(typeof body.id!=='string')return NextResponse.json({success:false},{status:400});await exec('DELETE FROM gallery_tag_feeds WHERE id=? AND workspaceId=?',body.id,requireWorkspaceId());return NextResponse.json({success:true,feeds:await listFeeds()});});
