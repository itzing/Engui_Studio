import { GET as legacyGET } from '@/app/api/gallery/assets/route';
import { settings } from '@/lib/visualTags/db';
import { requireWorkspaceId } from '@/lib/workspaces/context';
import { NextRequest,NextResponse } from 'next/server';
import { withWorkspaceRoute } from '@/lib/workspaces/route';
import { galleryPage } from '@/lib/visualTags/search';
export const dynamic='force-dynamic';
export const GET=withWorkspaceRoute(async(request:NextRequest)=>{try{const cfg=await settings(requireWorkspaceId());if(!cfg?.enabled||!cfg.activeId)return legacyGET(request);return NextResponse.json(await galleryPage(new URL(request.url).searchParams),{headers:{'Cache-Control':'no-store'}});}catch{return NextResponse.json({success:false,error:'Could not load the indexed gallery.'},{status:400});}});
