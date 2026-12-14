/** Content-free administration for the dedicated helper endpoint. No payload/log inspection. */
import { PrismaClient } from '@prisma/client';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
const db=new PrismaClient({datasourceUrl:process.env.ENGUI_DATABASE_URL||'file:'+path.resolve('prisma/db/database.db'),log:[]});
const NAME='Engui_Qwen3_VL_32B_Helper_secure';
const API='https://api.runpod.io/v2';
async function main(){
 const rows=await db.userSetting.findMany({where:{userId:'user-with-settings',OR:[{serviceName:'runpod',configKey:{in:['apiKey','fieldEncKeyB64']}},{serviceName:'s3',configKey:{in:['endpointUrl','bucketName','accessKeyId','secretAccessKey','region']}}]},select:{serviceName:true,configKey:true,configValue:true}});
 const settings=Object.fromEntries(rows.map(r=>[r.serviceName+'.'+r.configKey,r.configValue]));
 const key=settings['runpod.apiKey'];if(!key)throw new Error('MISSING_RUNPOD_KEY');
 const request=async(route:string,body?:unknown,method?:string)=>{const res=await fetch(API+route,{method:method||(body?'POST':'GET'),headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},signal:AbortSignal.timeout(60000),...(body?{body:JSON.stringify(body)}:{})});if(!res.ok){await res.body?.cancel();throw new Error('RUNPOD_METADATA_HTTP_'+res.status);}return res.json();};
 const command=process.argv[2]||'status';
 const list=await request('/serverless');let endpoint=list.endpoints.find((e:any)=>e.name===NAME);
 if(command==='create'){
  const image=process.argv[3];if(!/^itzing\/engui-qwen3-helper@sha256:[a-f0-9]{64}$/.test(image||''))throw new Error('IMMUTABLE_IMAGE_REQUIRED');
  if(endpoint&&endpoint.image!==image)throw new Error('EXISTING_ENDPOINT_IMAGE_DIFFERS');
  if(!endpoint){
   const env={FIELD_ENC_KEY_B64:settings['runpod.fieldEncKeyB64'],ENGUI_S3_ENDPOINT:settings['s3.endpointUrl'],ENGUI_S3_BUCKET:settings['s3.bucketName'],ENGUI_S3_ACCESS_KEY:settings['s3.accessKeyId'],ENGUI_S3_SECRET_KEY:settings['s3.secretAccessKey'],ENGUI_S3_REGION:(settings['s3.region']||'us-east-1').toLowerCase(),RUNPOD_LOG_LEVEL:'ERROR'};
   if(Object.values(env).some(v=>!v)||Buffer.from(env.FIELD_ENC_KEY_B64,'base64').length!==32)throw new Error('MISSING_SECURE_TRANSPORT_SETTINGS');
   endpoint=await request('/serverless',{name:NAME,type:'QUEUE',image,disk:50,ports:[],env,gpu:{pools:['AMPERE_80'],count:1,minCudaVersion:'12.8'},workers:{min:0,max:1,idleTimeout:5,initTimeout:3600},scaling:{type:'QUEUE_DELAY',queueDelay:4},timeout:900000,flashboot:'OFF'});
  }
 }else if(command==='update'){
  const image=process.argv[3];if(!/^itzing\/engui-qwen3-helper@sha256:[a-f0-9]{64}$/.test(image||''))throw new Error('IMMUTABLE_IMAGE_REQUIRED');
  if(!endpoint)throw new Error('ENDPOINT_NOT_FOUND');
  const active=await db.helperRun.count({where:{endpointId:endpoint.id,status:{notIn:['completed','failed','cancelled']}}});
  const previews=await db.tagModelPreview.count({where:{status:{in:['queued','running']}}});
  if(active||previews)throw new Error('ACTIVE_HELPER_WORK');
  const response=await fetch('https://api.runpod.ai/v2/'+endpoint.id+'/health',{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(30000)});
  if(!response.ok){await response.body?.cancel();throw new Error('HEALTH_UNAVAILABLE');}
  const health=await response.json();if((health.jobs?.inProgress||0)||(health.jobs?.inQueue||0)||(health.workers?.running||0))throw new Error('ACTIVE_PROVIDER_WORK');
  const previousImage=endpoint.image;
  if(endpoint.image!==image)endpoint=await request('/serverless/'+endpoint.id,{image},'PATCH');
  if(endpoint.image!==image)throw new Error('IMAGE_UPDATE_UNCONFIRMED');
  if(process.env.HELPER_PREVIOUS_IMAGE_PATH)writeFileSync(process.env.HELPER_PREVIOUS_IMAGE_PATH,JSON.stringify({id:endpoint.id,image:previousImage},null,2),{mode:0o600});
 }else if(command==='configure'){
  if(!endpoint)throw new Error('ENDPOINT_NOT_FOUND');
  const identity={userId:'user-with-settings',serviceName:'runpod',configKey:'endpoints.qwen3-vl-helper'};
  await db.userSetting.upsert({where:{userId_serviceName_configKey:identity},create:{...identity,configValue:endpoint.id,isEncrypted:false},update:{configValue:endpoint.id}});
 }else if(command==='catalog'){
  const catalog=await request('/catalog/gpus');console.log(JSON.stringify(catalog));return;
 }else if(command!=='status')throw new Error('UNKNOWN_COMMAND');
 const summary=endpoint?{id:endpoint.id,name:endpoint.name,image:endpoint.image,gpu:endpoint.gpu,workers:endpoint.workers,requestUrls:endpoint.requestUrls}: {exists:false};
 if(process.env.HELPER_RECEIPT_PATH)writeFileSync(process.env.HELPER_RECEIPT_PATH,JSON.stringify(summary,null,2),{mode:0o600});
 console.log(JSON.stringify(summary));
}
main().catch(e=>{console.error(/^([A-Z_]+)(_[0-9]+)?$/.test(e?.message)?e.message:'HELPER_ADMIN_FAILED');process.exitCode=1;}).finally(()=>db.$disconnect());
