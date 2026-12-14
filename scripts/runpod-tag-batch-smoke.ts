/** Synthetic English-only technical smoke. Never print model content or credentials. */
import {PrismaClient} from '@prisma/client';
import {S3Client,PutObjectCommand,DeleteObjectCommand} from '@aws-sdk/client-s3';
import {randomUUID} from 'node:crypto';import {readFileSync,writeFileSync,existsSync} from 'node:fs';import path from 'node:path';import sharp from 'sharp';
import {createStructuredEnvelope,createMediaEnvelope,decryptStructuredEnvelope,buildInputStoragePath,storagePathToS3Key} from '../src/lib/secureTransport';
const db=new PrismaClient({datasourceUrl:'file:'+path.resolve('prisma/db/database.db'),log:[]});
const dir=process.env.HELPER_SMOKE_DIR;if(!dir)throw new Error('SMOKE_DIRECTORY_REQUIRED');
const journalPath=path.join(dir,'remote-smoke-journal.json');
const journal:any=existsSync(journalPath)?JSON.parse(readFileSync(journalPath,'utf8')):{};
const save=()=>writeFileSync(journalPath,JSON.stringify(journal,null,2),{mode:0o600});
async function main(){
 const endpoint=process.argv[2];if(!/^[a-zA-Z0-9_-]+$/.test(endpoint||''))throw new Error('ENDPOINT_REQUIRED');
 if(journal.endpoint&&journal.endpoint!==endpoint)throw new Error('ENDPOINT_CHANGED');journal.endpoint=endpoint;save();
 const rows=await db.userSetting.findMany({where:{userId:'user-with-settings',OR:[{serviceName:'runpod',configKey:{in:['apiKey','fieldEncKeyB64']}},{serviceName:'s3',configKey:{in:['endpointUrl','bucketName','accessKeyId','secretAccessKey','region']}}]},select:{serviceName:true,configKey:true,configValue:true}});
 const s=Object.fromEntries(rows.map(r=>[r.serviceName+'.'+r.configKey,r.configValue]));const master=Buffer.from(s['runpod.fieldEncKeyB64'],'base64');
 const storage=new S3Client({endpoint:s['s3.endpointUrl'],region:(s['s3.region']||'us-east-1').toLowerCase(),forcePathStyle:true,credentials:{accessKeyId:s['s3.accessKeyId'],secretAccessKey:s['s3.secretAccessKey']}});
 const request=async(route:string,body?:unknown)=>{const response=await fetch('https://api.runpod.ai/v2/'+endpoint+'/'+route,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+s['runpod.apiKey'],'Content-Type':'application/json'},signal:AbortSignal.timeout(30000),...(body?{body:JSON.stringify(body)}:{})});if(!response.ok){await response.body?.cancel();throw new Error('PROVIDER_HTTP_'+response.status);}return response.json();};
 for(const name of ['text','tag-batch']){
  let row=journal[name];
  if(row?.status==='completed')continue;
  if(row?.status==='dispatching'||row?.status==='unknown')throw new Error('SUBMISSION_UNKNOWN_NO_RETRY');
  if(!row){row=journal[name]={id:randomUUID(),attemptId:randomUUID(),status:'preparing',startedAt:Date.now()};save();}
  const binding={job_id:row.id,attempt_id:row.attemptId,model_id:'qwen3-vl-helper',direction:'engui_to_endpoint' as const};
  if(!row.remoteId){
   const keys=name==='long-tags'?Array.from({length:8},(_,i)=>'T'+i):['T0'];
   const schema={type:'object',properties:Object.fromEntries(keys.map(k=>[k,{type:'string',enum:['yes','no','unclear']}])),required:keys,additionalProperties:false};
   let messages:any=[{role:'system',content:'Respond briefly in English. This is a technical test using artificial non-sensitive data.'},{role:'user',content:'Return the single word Ready.'}];const media:any[]=[];
   if(name==='long-tags')messages=[{role:'system',content:'Classify the synthetic text using only the supplied JSON keys and yes, no or unclear values. T0 through T7 each mean a blue circle is mentioned.'},{role:'user',content:'A blue circle on a plain white background. '.repeat(210).slice(0,8000)}];
   if(name==='vision'||name==='tag-batch'){
    const bytes=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="white"/><circle cx="256" cy="256" r="120" fill="blue"/></svg>')).png().toBuffer();
    const storagePath=buildInputStoragePath(row.id,row.attemptId,'source_image.bin');row.inputKey=storagePathToS3Key(storagePath);save();
    const encrypted=createMediaEnvelope(master,{...binding,role:'source_image',kind:'image'},bytes);
    await storage.send(new PutObjectCommand({Bucket:s['s3.bucketName'],Key:row.inputKey,Body:encrypted.ciphertext,ContentType:'application/octet-stream'}));
    media.push({role:'source_image',kind:'image',mime:'image/png',storage_path:storagePath,envelope:encrypted.envelope});
    messages=[{role:'system',content:'Classify the synthetic image using JSON. T0 means a circle is visible. Use yes, no or unclear.'},{role:'user',content:[{type:'text',text:'Inspect this artificial geometric image.'},{type:'image_url',image_url:{url:'engui://source_image'}}]}];
   }
   const body=name==='tag-batch'?{operation:'tag_test_v2',image:'engui://source_image',prompt:'A blue circle on a white background.',tags:Array.from({length:100},(_,i)=>({id:'T'+i,label:'Synthetic shape '+i,definition:'A blue circle is present on a white background. '.repeat(20),source:'both'}))}:{messages,max_tokens:256,temperature:0,...(name==='text'?{}:{response_format:{type:'json_schema',json_schema:{name:'tag_decisions',strict:true,schema}}})};
   row.status='dispatching';save();
   try{const receipt=await request('run',{input:{prompt_secure:createStructuredEnvelope(master,binding,body),media_inputs:media},policy:{executionTimeout:840000,ttl:900000}});if(typeof receipt.id!=='string')throw new Error();row.remoteId=receipt.id;row.status='submitted';save();}catch{row.status='unknown';save();throw new Error('SUBMISSION_UNKNOWN_NO_RETRY');}
  }
  console.log(JSON.stringify({test:name,status:row.status,remoteId:row.remoteId}));
  const deadline=row.startedAt+25*60000;let finished=false;
  while(Date.now()<deadline){
   let state:any;try{state=await request('status/'+encodeURIComponent(row.remoteId));}catch{await new Promise(r=>setTimeout(r,5000));continue;}
   if(['COMPLETED','FAILED','CANCELLED','TIMED_OUT'].includes(state.status)){
    if(row.inputKey)await storage.send(new DeleteObjectCommand({Bucket:s['s3.bucketName'],Key:row.inputKey}));
    if(state.status!=='COMPLETED'){row.status='failed';row.providerStatus=state.status;save();throw new Error('PROVIDER_JOB_FAILED');}
    const envelope=state.output?.transport_result_secure;if(!envelope)throw new Error('ENCRYPTED_RESULT_REQUIRED');
    const decoded=decryptStructuredEnvelope<any>(master,envelope,{...binding,direction:'endpoint_to_engui'});
    if(decoded.status!=='completed')throw new Error('WORKER_TECHNICAL_FAILURE');const choice=decoded.completion?.choices?.[0];
    if(choice?.finish_reason!=='stop'||typeof choice.message?.content!=='string'||!choice.message.content.trim())throw new Error('INVALID_COMPLETION');
    if(name==='tag-batch'){const result=JSON.parse(choice.message.content),keys=Array.from({length:100},(_,i)=>'T'+i);if(result.version!==2||Object.keys(result.decisions).sort().join()!==keys.sort().join()||Object.values(result.decisions).some((v:any)=>!['yes','no','unclear'].includes(v.visual)||!['yes','no','unclear'].includes(v.prompt)))throw new Error('INVALID_CLASSIFICATION_SCHEMA');if(result.metrics.visualPasses<2||result.metrics.promptPasses<2||result.metrics.maxBatchTags<=8)throw new Error('ADAPTIVE_SPLIT_NOT_PROVEN');row.metrics=result.metrics;}
    row.status='completed';row.elapsedMs=Date.now()-row.startedAt;row.delayMs=state.delayTime;row.executionMs=state.executionTime;row.inferenceMs=decoded.inference_ms;row.encryptedRoundTrip=true;row.structureValid=true;save();console.log(JSON.stringify({test:name,...row}));finished=true;break;
   }
   await new Promise(r=>setTimeout(r,3000));
  }
  if(!finished){await request('cancel/'+encodeURIComponent(row.remoteId),{});row.status='cancel_requested';save();throw new Error('SMOKE_TIMEOUT');}
 }
 writeFileSync(path.join(dir!,'remote-smoke.exit'),'0\n');
}
main().catch(e=>{console.error(/^[A-Z_0-9]+$/.test(e?.message)?e.message:'SYNTHETIC_SMOKE_FAILED');writeFileSync(path.join(dir!,'remote-smoke.exit'),'1\n');process.exitCode=1;}).finally(()=>db.$disconnect());
