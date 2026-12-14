/** Synthetic only; status/structure output, never model decisions. */
import {writeFileSync} from 'node:fs';import path from 'node:path';import {execFileSync,spawn} from 'node:child_process';import sharp from 'sharp';
import {prepareVision,loadVisionModel} from '../src/lib/tagPreview/provider';import {TAG_MODELS} from '../src/lib/tagPreview/models';
const dir=process.env.TAG_SMOKE_DIR!;const system=(action:string,name:string)=>execFileSync('systemctl',['--user',action,name],{env:{...process.env,XDG_RUNTIME_DIR:'/run/user/1001'},encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
const active=(name:string)=>{try{return system('is-active',name)==='active';}catch{return false;}};
async function main(){
 const prior={text:active('prompt-helper-llama.service'),vision:active('vision-prompt-helper-llama.service')};
 let priorModels:string[]=[];try{const response=await fetch('http://127.0.0.1:8013/models');const data=await response.json();priorModels=data.data.filter((m:any)=>m.status?.value==='loaded').map((m:any)=>m.id);}catch{}
 const report:any={syntheticOnly:true,models:[]};writeFileSync(path.join(dir,'local-before.json'),JSON.stringify({prior,priorModels}));
 try{
  const image='data:image/png;base64,'+(await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="white"/><circle cx="128" cy="128" r="80" fill="blue"/></svg>')).png().toBuffer()).toString('base64');
  await prepareVision();
  for(const model of TAG_MODELS.filter(m=>m.id!=='qwen3-vl-32b-runpod')){
   const controller=new AbortController();await loadVisionModel({baseUrl:'http://127.0.0.1:8013',model:model.engineId,apiKey:''},controller.signal);
   const job={operation:'tag_test_v2',image,prompt:'A blue circle on a white background.',tags:Array.from({length:12},(_,i)=>({id:'T'+i,label:'Shape '+i,definition:'A blue circle is present.',source:'both'}))};
   const started=Date.now();const decoded:any=await new Promise((resolve,reject)=>{
    const child=spawn('python3',['-I','workers/runpod-helper/tag_test.py'],{stdio:['pipe','pipe','ignore']});let out='';const timer=setTimeout(()=>{child.kill('SIGKILL');reject(new Error('SMOKE_TIMEOUT'));},180000);
    child.stdout.on('data',c=>{out+=c;if(out.length>128000){child.kill('SIGKILL');reject(new Error('OUTPUT_LIMIT'));}});child.on('error',()=>{clearTimeout(timer);reject(new Error('EXECUTOR_UNAVAILABLE'));});child.on('close',code=>{clearTimeout(timer);try{if(code!==0)throw new Error();resolve(JSON.parse(out));}catch{reject(new Error('INVALID_EXECUTOR_RESPONSE'));}});child.stdin.end(JSON.stringify({profileId:model.id,job}));
   });
   if(!decoded.ok)throw new Error('EXECUTOR_'+decoded.code);
   const value=decoded.result;if(Object.keys(value.decisions).length!==12||Object.values(value.decisions).some((d:any)=>!['yes','no','unclear'].includes(d.visual)||!['yes','no','unclear'].includes(d.prompt)))throw new Error('INVALID_DECISIONS');
   report.models.push({id:model.id,structureValid:true,elapsedMs:Date.now()-started,...value.metrics});writeFileSync(path.join(dir,'local-smoke.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report.models.at(-1)));
  }
  writeFileSync(path.join(dir,'local-smoke.exit'),'0\n');
 }finally{
  if(prior.text){system('stop','vision-prompt-helper-llama.service');system('start','prompt-helper-llama.service');}
  else if(!prior.vision)system('stop','vision-prompt-helper-llama.service');
  else if(priorModels[0])await loadVisionModel({baseUrl:'http://127.0.0.1:8013',model:priorModels[0],apiKey:''},new AbortController().signal);
 }
}
main().catch(e=>{console.error(/^[A-Z_]+$/.test(e?.message)?e.message:'LOCAL_SMOKE_FAILED');writeFileSync(path.join(dir,'local-smoke.exit'),'1\n');process.exitCode=1;});
