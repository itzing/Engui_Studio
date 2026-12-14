"""Encrypted-only, single-model helper. Never log inputs, outputs or exceptions."""
import base64,gc,json,os,subprocess,time,urllib.request,urllib.error
from pathlib import Path
from tag_test import validate_tag_test,execute_tag_test,LlamaClient,TagError
from secure import MODEL,InvalidRequest,require,key_from_env,binding_from,decrypt,encrypt,storage_key,S3Store,MAX_IMAGE

ALIAS="qwen3-vl-32b-abliterated-q8"
MAX_JSON=2*1024*1024
SERVER="http://127.0.0.1:8080"


def validate_chat(value):
    require(isinstance(value,dict),"Invalid request")
    require(set(value)<= {'messages','temperature','max_tokens','response_format'},"Unsupported request field")
    messages=value.get('messages')
    require(isinstance(messages,list) and 1<=len(messages)<=8,"Invalid messages")
    images=0
    for message in messages:
        require(isinstance(message,dict) and set(message)=={'role','content'},"Invalid message")
        require(message['role'] in ['system','user','assistant'],"Invalid role")
        content=message['content']
        if isinstance(content,str):
            require(len(content)<=64000,"Text limit")
        else:
            require(isinstance(content,list) and 1<=len(content)<=4,"Invalid content")
            for part in content:
                require(isinstance(part,dict),"Invalid content")
                if part.get('type')=='text':
                    require(set(part)=={'type','text'} and isinstance(part['text'],str) and len(part['text'])<=64000,"Invalid text")
                else:
                    require(part=={'type':'image_url','image_url':{'url':'engui://source_image'}},"Only bound encrypted images are allowed")
                    images+=1
    require(images<=1,"Image limit")
    tokens=value.get('max_tokens',1024)
    temperature=value.get('temperature',0)
    require(type(tokens) is int and 1<=tokens<=8192,"Output limit")
    require(type(temperature) in (float,int) and 0<=temperature<=1,"Invalid temperature")
    if 'response_format' in value:
        fmt=value['response_format']
        require(isinstance(fmt,dict) and fmt.get('type')=='json_schema' and isinstance(fmt.get('json_schema'),dict),"Invalid response format")
        schema=fmt['json_schema'].get('schema',{})
        require(schema.get('type')=='object' and schema.get('additionalProperties') is False,"Invalid schema")
        props=schema.get('properties',{})
        require(1<=len(props)<=8 and sorted(props)==sorted(schema.get('required',[])),"Invalid schema")
        require(all(k=='T'+str(i) and v=={'type':'string','enum':['yes','no','unclear']} for i,(k,v) in enumerate(props.items())),"Invalid schema")
    return images


def local_completion(chat):
    payload={**chat,'model':ALIAS,'stream':False,'cache_prompt':False,'chat_template_kwargs':{'enable_thinking':False}}
    request=urllib.request.Request(SERVER+'/v1/chat/completions',data=json.dumps(payload).encode(),headers={'Content-Type':'application/json'})
    with urllib.request.urlopen(request,timeout=840) as response:
        raw=response.read(MAX_JSON+1)
    require(len(raw)<=MAX_JSON,"Output limit")
    result=json.loads(raw)
    choice=result.get('choices',[{}])[0]
    content=choice.get('message',{}).get('content')
    require(isinstance(content,str) and 0<len(content)<=128000,"Invalid output")
    require(choice.get('finish_reason')!='length',"Output truncated")
    # Drop auxiliary/reasoning fields and provider diagnostics.
    return {'choices':[{'finish_reason':'stop','message':{'role':'assistant','content':content}}]}


def handle(job,store_factory=S3Store,completion=local_completion,tag_client_factory=None):
    master=None; binding=None
    try:
        value=job.get('input')
        require(isinstance(value,dict) and set(value)<= {'prompt_secure','media_inputs'},"Secure request required")
        envelope=value.get('prompt_secure')
        binding=binding_from(envelope);master=key_from_env()
        require(len(envelope.get('ciphertext',''))<=MAX_JSON*2,"Request limit")
        raw=decrypt(master,envelope,binding)
        require(len(raw)<=MAX_JSON,"Request limit")
        chat=json.loads(raw);tag_test=isinstance(chat,dict) and chat.get('operation')=='tag_test_v2'
        images=validate_tag_test(chat) if tag_test else validate_chat(chat)
        media=value.get('media_inputs',[])
        require(isinstance(media,list) and len(media)==images,"Encrypted image mismatch")
        if images:
            item=media[0]
            require(isinstance(item,dict) and set(item)=={'role','kind','mime','storage_path','envelope'},"Invalid media")
            require(item['role']=='source_image' and item['kind']=='image' and item['mime'] in ['image/jpeg','image/png','image/webp'],"Invalid media")
            key=storage_key(item['storage_path'],binding,'input')
            ciphertext=store_factory().read(key)
            decoded=decrypt(master,item['envelope'],{**binding,'role':'source_image','kind':'image'},ciphertext)
            require(0<len(decoded)<=MAX_IMAGE,"Image limit")
            image='data:'+item['mime']+';base64,'+base64.b64encode(decoded).decode()
            if tag_test:chat['image']=image
            for msg in ([] if tag_test else chat['messages']):
                if isinstance(msg['content'],list):
                    for part in msg['content']:
                        if part['type']=='image_url':part['image_url']['url']=image
        started=time.monotonic()
        if tag_test:
            client=tag_client_factory() if tag_client_factory else LlamaClient('qwen3-vl-32b-runpod',SERVER)
            result={'choices':[{'finish_reason':'stop','message':{'role':'assistant','content':json.dumps(execute_tag_test(chat,client),separators=(',',':'))}}]}
        else:result=completion(chat)
        response={'status':'completed','completion':result,'inference_ms':round((time.monotonic()-started)*1000)}
    except Exception as error:
        # Never pass exception messages, request fields, model output or stack traces to RunPod.
        if master is None or binding is None:return {'error_code':'INVALID_SECURE_REQUEST'}
        response={'status':'failed','error_code':error.code if isinstance(error,TagError) else 'HELPER_FAILED'}
    envelope,_=encrypt(master,{**binding,'direction':'endpoint_to_engui'},json.dumps(response,ensure_ascii=False).encode(),structured=True)
    gc.collect()
    return {'transport_result_secure':envelope}


def start_model():
    require(Path('/models/model.gguf').is_file() and Path('/models/mmproj.gguf').is_file(),"Baked model missing")
    proc=subprocess.Popen(['/opt/llama/bin/llama-server','--model','/models/model.gguf','--mmproj','/models/mmproj.gguf','--alias',ALIAS,'--host','127.0.0.1','--port','8080','--ctx-size','16384','--parallel','1','--n-gpu-layers','99','--flash-attn','on','--cache-type-k','q8_0','--cache-type-v','q8_0','--log-disable'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    deadline=time.monotonic()+300
    while time.monotonic()<deadline:
        if proc.poll() is not None:raise RuntimeError('MODEL_START_FAILED')
        try:
            with urllib.request.urlopen(SERVER+'/health',timeout=2) as res:
                if res.status==200:return proc
        except Exception:time.sleep(1)
    proc.terminate();raise RuntimeError('MODEL_START_TIMEOUT')

if __name__=='__main__':
    try:
        key_from_env()
        model_process=start_model()
        import runpod
        runpod.serverless.start({'handler':handle})
    except Exception:
        print('HELPER_START_FAILED',flush=True)
        raise SystemExit(1)
