import { GET as legacyGET } from '@/app/api/carousel/feed-window/route';
import { settings } from '@/lib/visualTags/db';
import { requireWorkspaceId } from '@/lib/workspaces/context';
import { NextRequest,NextResponse } from 'next/server';
import { withWorkspaceRoute } from '@/lib/workspaces/route';
import { feedWindow } from '@/lib/visualTags/feed';
export const dynamic='force-dynamic';
export const GET=withWorkspaceRoute(async(request:NextRequest)=>{try{const cfg=await settings(requireWorkspaceId());if(!cfg?.enabled||!cfg.activeId)return legacyGET(request);return NextResponse.json(await feedWindow(new URL(request.url).searchParams),{headers:{'Cache-Control':'no-store'}});}catch{return NextResponse.json({success:false,error:'Could not load this feed. Refresh and retry.'},{status:400});}});
