import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
const state=vi.hoisted(()=>({foreign:false}));
vi.mock('@/lib/prisma',()=>({prisma:{workspaceFile:{findFirst:async()=>state.foreign?{id:'foreign'}:null}}}));
import { previewImage } from '@/lib/visualInput/image';
import { workspaceContext } from '@/lib/workspaces/context';
let dir:string;let spy:ReturnType<typeof vi.spyOn>;
const load=(url:string)=>workspaceContext.run({kind:'workspace',workspaceId:'test-a'},()=>previewImage(url));
beforeAll(async()=>{dir=await fs.mkdtemp(path.join(os.tmpdir(),'tag-media-'));await fs.mkdir(path.join(dir,'public/uploads'),{recursive:true});await sharp({create:{width:32,height:16,channels:3,background:'blue'}}).png().toFile(path.join(dir,'public/uploads/synthetic.png'));await fs.writeFile(path.join(dir,'public/uploads/empty.png'),'');await fs.writeFile(path.join(dir,'outside.txt'),'outside');await fs.symlink(path.join(dir,'outside.txt'),path.join(dir,'public/uploads/escape.png'));});
beforeEach(()=>{spy=vi.spyOn(process,'cwd').mockReturnValue(dir);});
afterAll(async()=>{spy.mockRestore();await fs.rm(dir,{recursive:true,force:true});});
describe('bounded local image/cover transport',()=>{
 it('converts only a synthetic local image to bounded JPEG',async()=>{const result=await load('/uploads/synthetic.png');const image=await sharp(Buffer.from(result.split(',')[1],'base64')).metadata();expect(image.format).toBe('jpeg');expect(image.width).toBe(32);});
 it.each(['https://outside.invalid/a.png','/uploads/../outside.txt','/uploads/%2e%2e/outside.txt','/uploads/escape.png','/uploads/empty.png','/uploads/missing.png','@local/tmp/file.png','/generations/gallery/test-b/file.png'])('rejects inaccessible/unsafe sources without echoing paths %#',async url=>{await expect(load(url)).rejects.toThrow('MEDIA_UNAVAILABLE');});
 it('rejects files owned by another workspace',async()=>{state.foreign=true;try{await expect(load('/uploads/synthetic.png')).rejects.toThrow('MEDIA_UNAVAILABLE');}finally{state.foreign=false;}});
});
