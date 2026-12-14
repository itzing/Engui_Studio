"""Private pipe worker. One GPU session, sequential inputs, no content logging."""
import os,sys
from pathlib import Path
if os.environ.get("ENGUI_JOYTAG_CUDA_LIBS") != "1":
 libs=sorted((Path(sys.prefix)/"lib/python3.12/site-packages/nvidia").glob("*/lib"))
 os.environ["LD_LIBRARY_PATH"]=":".join(str(p) for p in libs)+":"+os.environ.get("LD_LIBRARY_PATH","")
 os.environ["ENGUI_JOYTAG_CUDA_LIBS"]="1"
 os.execv(sys.executable,[sys.executable,__file__]+sys.argv[1:])
import json,base64,time,hashlib
import numpy as np
from infer import session,prepare,ROOT,REVISION
try:
 manifest=json.loads((ROOT/'manifest.json').read_text())
 assert manifest['revision']==REVISION
 assert hashlib.sha256((ROOT/'selected_tags.csv').read_bytes()).hexdigest()==manifest['files']['selected_tags.csv']['sha256']
 engine=session()
 while True:
  line=sys.stdin.buffer.readline(17_000_001)
  if not line:break
  if len(line)>17_000_000:break
  request=json.loads(line); ident=request['id']
  try:
   data=base64.b64decode(request['image'],validate=True)
   if len(data)>12_000_000:raise ValueError()
   tensor=prepare(data);start=time.monotonic()
   values=np.asarray(engine.run(None,{engine.get_inputs()[0].name:tensor})[0]).reshape(-1)
   if values.shape!=(10861,) or not np.isfinite(values).all() or (values<0).any() or (values>1).any():raise ValueError()
   response={'id':ident,'values':values.tolist(),'inferenceMs':(time.monotonic()-start)*1000,'device':'cuda'}
   print(json.dumps(response,separators=(',',':')),flush=True)
   del data,tensor,values,response,request,line
  except Exception:print(json.dumps({'id':ident,'error':'INFERENCE_FAILED'}),flush=True)
except Exception:sys.exit(2)
