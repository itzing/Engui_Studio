import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync,readFileSync,writeFileSync,rmSync } from 'node:fs';
import {tmpdir} from 'node:os';import path from 'node:path';import {execFileSync} from 'node:child_process';
import type {PrismaClient} from '@prisma/client';
const mock=vi.hoisted(()=>({store:new Map<string,Buffer>(),config:vi.fn()}));
vi.mock('@/lib/runpodHelper/config',async importOriginal=>({...await importOriginal<any>(),helperConfig:mock.config}));
vi.mock('@aws-sdk/client-s3',async importOriginal=>({...await importOriginal<any>(),S3Client:class {async send(command:any){if(command.constructor.name==='PutObjectCommand'){mock.store.set(command.input.Key,Buffer.from(command.input.Body));return{};}if(command.constructor.name==='DeleteObjectCommand'){mock.store.delete(command.input.Key);return{};}throw new Error('Unexpected storage command');}}}));
let db:PrismaClient,dir:string,api:typeof import('@/lib/runpodHelper/client'),context:typeof import('@/lib/workspaces/context'),crypto:typeof import('@/lib/secureTransport');
const previous=process.env.ENGUI_DATABASE_URL;
const key=Buffer.alloc(32,7),config={endpointId:'synthetic-endpoint',apiKey:'synthetic-key',masterKey:key,storage:{endpoint:'https://synthetic.invalid',bucket:'test',region:'us-east-1',credentials:{accessKeyId:'x',secretAccessKey:'y'}}};
let runs=0,mode='complete',wire:string[]=[];const outputs=new Map<string,unknown>();
const body={messages:[{role:'user',content:'SYNTHETIC_PRIVATE_INPUT'}],max_tokens:32,temperature:0};
const inWorkspace=(fn:()=>Promise<any>,workspaceId='a')=>context.workspaceContext.run({kind:'workspace',workspaceId,userId:'user-with-settings',revision:0},fn);
beforeAll(async()=>{
 dir=mkdtempSync(path.join(tmpdir(),'engui-helper-test-'));const url='file:'+path.join(dir,'test.db');const schema=path.join(dir,'schema.prisma');writeFileSync(schema,readFileSync('prisma/schema.prisma','utf8').replace('file:./db/database.db',url));
 execFileSync(process.execPath,['node_modules/prisma/build/index.js','db','push','--schema',schema,'--skip-generate'],{stdio:'pipe'});process.env.ENGUI_DATABASE_URL=url;
 db=(await import('@/lib/prisma')).prisma;context=await import('@/lib/workspaces/context');crypto=await import('@/lib/secureTransport');api=await import('@/lib/runpodHelper/client');
 for(const id of ['a','b'])await db.workspace.create({data:{id,userId:'user-with-settings',name:id}});
},60000);
beforeEach(async()=>{
 await api.reconcileHelperRuns();
 clearInterval((globalThis as any).enguiHelperSupervisor);delete(globalThis as any).enguiHelperSupervisor;
 await db.helperRun.deleteMany({});mock.store.clear();mock.config.mockResolvedValue(config);runs=0;mode='complete';wire=[];outputs.clear();
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
  if(url.endsWith('/run')){
   runs++;wire.push(String(init?.body));if(mode==='unknown')throw new Error('PRIVATE_PROVIDER_EXCEPTION');
   const request=JSON.parse(String(init?.body));const binding=request.input.prompt_secure.binding;const decoded=crypto.decryptStructuredEnvelope<any>(key,request.input.prompt_secure,binding);
   if(decoded.operation==='tag_test_v2')expect(decoded.tags.length).toBeGreaterThan(8);else expect(decoded.messages.length).toBeGreaterThan(0);
   if(request.input.media_inputs.length){const media=request.input.media_inputs[0];const bytes=mock.store.get(crypto.storagePathToS3Key(media.storage_path))!;expect(bytes.toString()).not.toContain('SYNTHETIC_IMAGE');expect(crypto.decryptMediaCiphertext(key,media.envelope,media.envelope.binding,bytes).toString()).toBe('SYNTHETIC_IMAGE');expect(decoded.operation==='tag_test_v2'?decoded.image:decoded.messages[0].content[1].image_url.url).toBe('engui://source_image');}
   const envelope=crypto.createStructuredEnvelope(key,{...binding,direction:'endpoint_to_engui',...(mode==='tamper'?{attempt_id:'other'}:{})},{status:'completed',completion:{choices:[{finish_reason:'stop',message:{content:'SYNTHETIC_RESULT'}}]}});
   outputs.set('remote-'+runs,{transport_result_secure:envelope});return Response.json({id:'remote-'+runs,status:'IN_QUEUE'});
  }
  if(url.includes('/cancel/')){mode='cancelled';return Response.json({status:'CANCELLED'});}
  if(url.includes('/status/')){const id=url.split('/').pop()!;return Response.json({id,status:mode==='hold'?'IN_PROGRESS':mode==='cancelled'?'CANCELLED':'COMPLETED',output:outputs.get(id)});}
  if(url.endsWith('/health'))return Response.json({workers:{idle:0}});
  throw new Error('Unexpected provider request');
 }));
});
afterAll(async()=>{clearInterval((globalThis as any).enguiHelperSupervisor);delete(globalThis as any).enguiHelperSupervisor;await db?.$disconnect();await(globalThis as any).enguiAuditPrisma?.$disconnect();vi.unstubAllGlobals();if(previous===undefined)delete process.env.ENGUI_DATABASE_URL;else process.env.ENGUI_DATABASE_URL=previous;if(dir)rmSync(dir,{recursive:true,force:true});});
describe('protected RunPod helper lifecycle using artificial data',()=>{
 it('interoperates with the actual Python worker envelope contract',()=>{
  const binding={job_id:'synthetic-cross-language',attempt_id:'attempt-one',model_id:'qwen3-vl-helper',direction:'engui_to_endpoint' as const};
  const envelope=crypto.createStructuredEnvelope(key,binding,body);
  const python="import sys,json,os;sys.path.insert(0,'workers/runpod-helper');from handler import handle;print(json.dumps(handle(json.load(sys.stdin),completion=lambda chat:{'choices':[{'finish_reason':'stop','message':{'content':'SYNTHETIC_REPLY'}}]})))";
  const result=JSON.parse(execFileSync('python3',['-c',python],{input:JSON.stringify({input:{prompt_secure:envelope,media_inputs:[]}}),env:{...process.env,FIELD_ENC_KEY_B64:key.toString('base64')},encoding:'utf8'}));
  expect(crypto.decryptStructuredEnvelope<any>(key,result.transport_result_secure,{...binding,direction:'endpoint_to_engui'}).status).toBe('completed');
 });
 it('encrypts input/output and deduplicates completed request keys',async()=>{
  const ctx={requestKey:'same-request'};await inWorkspace(()=>api.remoteChat(body,ctx,'text'));await inWorkspace(()=>api.remoteChat(body,ctx,'text'));expect(runs).toBe(1);expect(wire.join()).not.toContain('SYNTHETIC_PRIVATE_INPUT');
  const row=await db.helperRun.findFirstOrThrow();expect(row.status).toBe('completed');expect(row.responseEnvelope).not.toContain('SYNTHETIC_RESULT');
  await expect(inWorkspace(()=>api.remoteChat({...body,max_tokens:50},ctx,'text'))).rejects.toThrow('REQUEST_KEY_CONFLICT');expect(runs).toBe(1);
 });
 it('uses ciphertext storage and removes image after completion',async()=>{
  const image={...body,messages:[{role:'user',content:[{type:'text',text:'Neutral image'},{type:'image_url',image_url:{url:'data:image/png;base64,'+Buffer.from('SYNTHETIC_IMAGE').toString('base64')}}]}]};
  await inWorkspace(()=>api.remoteChat(image,{requestKey:'image'},'vision'));await api.reconcileHelperRuns();expect(mock.store.size).toBe(0);expect(wire.join()).not.toContain(Buffer.from('SYNTHETIC_IMAGE').toString('base64'));
 });
 it('rejects output bound to another attempt',async()=>{mode='tamper';await expect(inWorkspace(()=>api.remoteChat(body,{requestKey:'tamper'},'text'))).rejects.toThrow('INVALID_SECURE_RESULT');});
 it('never retries uncertain paid submission even when called again',async()=>{
  mode='unknown';for(let i=0;i<2;i++)await expect(inWorkspace(()=>api.remoteChat(body,{requestKey:'unknown'},'text'))).rejects.toThrow('SUBMISSION_UNKNOWN');expect(runs).toBe(1);expect((await db.helperRun.findFirstOrThrow()).status).toBe('submission_unknown');
 });
 it('keeps request identities isolated between workspaces',async()=>{await inWorkspace(()=>api.remoteChat(body,{requestKey:'shared'},'text'),'a');await inWorkspace(()=>api.remoteChat(body,{requestKey:'shared'},'text'),'b');expect(runs).toBe(2);expect(await db.helperRun.count()).toBe(2);});
 it('cancels accepted provider jobs without treating cancellation acknowledgement as terminal evidence',async()=>{
  mode='hold';const controller=new AbortController();const promise=inWorkspace(()=>api.remoteChat(body,{requestKey:'cancel',signal:controller.signal},'text'));void promise.catch(()=>undefined);
  while(!runs)await new Promise(r=>setTimeout(r,10));controller.abort();await expect(promise).rejects.toThrow('CANCELLED');await api.reconcileHelperRuns();await api.reconcileHelperRuns();await api.reconcileHelperRuns();expect(runs).toBe(1);expect((await db.helperRun.findFirstOrThrow()).status).toBe('cancelled');
 });
 it('recovers persisted remote completion without resubmitting',async()=>{
  await inWorkspace(()=>api.remoteChat(body,{requestKey:'recover'},'text'));await api.reconcileHelperRuns();const row=await db.helperRun.findFirstOrThrow();await db.helperRun.update({where:{id:row.id},data:{status:'submitted',responseEnvelope:null,cleanupDone:false}});await api.reconcileHelperRuns();expect((await db.helperRun.findFirstOrThrow()).status).toBe('completed');expect(runs).toBe(1);
 });
 it('does not contact RunPod for already aborted calls',async()=>{const controller=new AbortController();controller.abort();await expect(inWorkspace(()=>api.remoteChat(body,{requestKey:'aborted',signal:controller.signal},'text'))).rejects.toThrow();expect(runs).toBe(0);});
 it('switches helper providers while retaining local configuration and never saves masked keys',async()=>{
  const {default:SettingsService}=await import('@/lib/settingsService');const service=new SettingsService();
  await db.userSetting.upsert({where:{userId_serviceName_configKey:{userId:'user-with-settings',serviceName:'runpod',configKey:'apiKey'}},create:{userId:'user-with-settings',serviceName:'runpod',configKey:'apiKey',configValue:'SYNTHETIC_SERVER_KEY',isEncrypted:false},update:{configValue:'SYNTHETIC_SERVER_KEY'}});
  await service.saveSettings('user-with-settings',{promptHelper:{provider:'local',local:{baseUrl:'http://127.0.0.1:8012',model:'synthetic-local'}}});
  await service.saveSettings('user-with-settings',{promptHelper:{provider:'runpod'},runpod:{apiKey:'********'} as any});
  const local=await db.userSetting.findFirstOrThrow({where:{serviceName:'promptHelper',configKey:'local.model'}});expect(local.configValue).toBe('synthetic-local');
  const stored=await service.getDecryptedSetting('user-with-settings','runpod','apiKey');expect(stored).toBe('SYNTHETIC_SERVER_KEY');
  const source:any={runpod:{apiKey:stored,fieldEncKeyB64:'SYNTHETIC_MASTER_KEY',endpoints:{}},promptHelper:{provider:'runpod',local:{apiKey:'SYNTHETIC_LOCAL_KEY'}}};
  const masked=service.maskSensitiveData(source);expect(JSON.stringify(masked)).not.toContain('SYNTHETIC_');expect(source.runpod.apiKey).toBe(stored);
  await service.saveSettings('user-with-settings',{promptHelper:{provider:'local'}});expect(await service.getDecryptedSetting('user-with-settings','promptHelper','provider')).toBe('local');
 });
 it('health probe never creates a paid inference request',async()=>{
  const values:Record<string,string>={'runpod.apiKey':'synthetic-api-key','runpod.fieldEncKeyB64':key.toString('base64'),'runpod.endpoints.qwen3-vl-helper':'synthetic-endpoint','s3.endpointUrl':'https://synthetic.invalid','s3.bucketName':'test','s3.accessKeyId':'x','s3.secretAccessKey':'y','s3.region':'us-east-1'};
  for(const [name,value] of Object.entries(values)){const [serviceName,...parts]=name.split('.');const configKey=parts.join('.');await db.userSetting.upsert({where:{userId_serviceName_configKey:{userId:'user-with-settings',serviceName,configKey}},create:{userId:'user-with-settings',serviceName,configKey,configValue:value},update:{configValue:value}});}
  const {testHelperConnection}=await import('@/lib/runpodHelper/config');await testHelperConnection();expect(runs).toBe(0);expect(vi.mocked(fetch).mock.calls[0][0]).toContain('/health');});

 it('submits the entire image-and-prompt tag test once with one encrypted media object',async()=>{
  const job={operation:'tag_test_v2' as const,tags:Array.from({length:20},(_,i)=>({id:'T'+i,label:'Synthetic shape',definition:'SYNTHETIC_PRIVATE_DEFINITION',source:'both' as const})),image:'data:image/png;base64,'+Buffer.from('SYNTHETIC_IMAGE').toString('base64'),prompt:'SYNTHETIC_PRIVATE_PROMPT'};
  const ctx={requestKey:'single-tag-test'};
  await inWorkspace(()=>api.remoteChat(job,ctx,'tag-test-v2'));await inWorkspace(()=>api.remoteChat(job,ctx,'tag-test-v2'));await api.reconcileHelperRuns();
  expect(runs).toBe(1);expect(await db.helperRun.count()).toBe(1);expect(mock.store.size).toBe(0);
  expect(wire.join()).not.toContain('SYNTHETIC_PRIVATE_DEFINITION');expect(wire.join()).not.toContain('SYNTHETIC_PRIVATE_PROMPT');
 });
 it('interoperates with the actual adaptive worker through one encrypted envelope',()=>{
  const binding={job_id:'synthetic-adaptive',attempt_id:'attempt-one',model_id:'qwen3-vl-helper',direction:'engui_to_endpoint' as const};
  const job={operation:'tag_test_v2',tags:Array.from({length:17},(_,i)=>({id:'T'+i,label:'Shape',definition:'A geometric shape.',source:'prompt'})),prompt:'A blue circle.'};
  const envelope=crypto.createStructuredEnvelope(key,binding,job);
  const python="import sys,json;sys.path[:0]=['workers/runpod-helper','workers/runpod-helper/tests'];from handler import handle;from test_tag_test import Fake;print(json.dumps(handle(json.load(sys.stdin),tag_client_factory=lambda:Fake(6))))";
  const wire=JSON.parse(execFileSync('python3',['-c',python],{input:JSON.stringify({input:{prompt_secure:envelope,media_inputs:[]}}),env:{...process.env,FIELD_ENC_KEY_B64:key.toString('base64')},encoding:'utf8'}));
  const result=crypto.decryptStructuredEnvelope<any>(key,wire.transport_result_secure,{...binding,direction:'endpoint_to_engui'});
  expect(result.status).toBe('completed');const decisions=JSON.parse(result.completion.choices[0].message.content);expect(decisions.metrics.promptPasses).toBe(3);expect(Object.keys(decisions.decisions)).toHaveLength(17);
 });

});
