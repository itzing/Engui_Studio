"""Build-only adapter normalization and exhaustive compatibility check."""
import hashlib
import json
import math
import shutil
import struct
from pathlib import Path

FILES = {
 'dr34ml4y-lt3x-v3': ('DR34ML4Y_LT3X_V3.safetensors', '79aa47aafc9079dfac59bf1ddef722bc1878f775e19887e67c534d7615347efc', 1440),
 'synthp': ('SynthP.safetensors', '7b730a1d7442d370d8224fae6f2650d703583b996955516fe145f964c25ce3c9', 576),
}

def sha256(path):
 h=hashlib.sha256()
 with path.open('rb') as f:
  while chunk:=f.read(8*1024*1024):h.update(chunk)
 return h.hexdigest()

def header(path):
 with path.open('rb') as f:
  length=struct.unpack('<Q',f.read(8))[0]
  if not 0<length<4000000:raise ValueError('Invalid header length')
  value=json.loads(f.read(length));value.pop('__metadata__',None);return value

def validate_pairs(adapter, base):
 pairs=[];covered=set()
 for key,entry in adapter.items():
  suffix=next((x for x in ['.lora_A.weight','.lora_down.weight'] if key.endswith(x)),None)
  if not suffix:continue
  stem=key[:-len(suffix)];up=stem+('.lora_B.weight' if suffix=='.lora_A.weight' else '.lora_up.weight')
  target='model.'+stem+'.weight'
  if up not in adapter or target not in base:raise ValueError('Missing pair or base target')
  a,b=entry['shape'],adapter[up]['shape']
  if len(a)!=2 or len(b)!=2 or a[0]<1 or b[1]!=a[0] or [b[0],a[1]]!=base[target]['shape']:raise ValueError('Adapter shape mismatch')
  alpha=stem+'.alpha'
  if alpha in adapter and adapter[alpha]['shape'] not in ([],[1]):raise ValueError('Invalid alpha shape')
  covered.update([key,up]);covered.update([alpha] if alpha in adapter else [])
  pairs.append((stem,key,up,alpha if alpha in adapter else None))
 if not pairs or covered!=set(adapter):raise ValueError('Unrecognized adapter tensors')
 return pairs

def scaled_up(tensor, alpha, rank):
 import torch
 scale=float(alpha)/rank
 if not math.isfinite(scale):raise ValueError('Invalid alpha')
 result=(tensor.float()*scale).to(tensor.dtype)
 if not torch.isfinite(result).all():raise ValueError('Non-finite scaled adapter')
 return result.contiguous()

def main(source,output,checkpoint):
 import torch
 from safetensors.torch import load_file,save_file
 output.mkdir(parents=True,exist_ok=True);base=header(checkpoint);manifest={}
 for ident,(filename,expected,count) in FILES.items():
  path=source/filename
  if sha256(path)!=expected:raise ValueError('Source checksum mismatch')
  pairs=validate_pairs(header(path),base)
  if len(pairs)!=count:raise ValueError('Unexpected adapter pair count')
  weights=load_file(str(path),device='cpu')
  if any(not torch.isfinite(x).all() for x in weights.values()):raise ValueError('Non-finite adapter weights')
  alphas=[]
  if ident=='synthp':
   normalized={}
   for stem,down,up,alpha in pairs:
    if alpha is None:raise ValueError('SynthP requires per-layer alpha')
    value=float(weights[alpha].item());alphas.append(value)
    normalized[stem+'.lora_A.weight']=weights[down].contiguous()
    normalized[stem+'.lora_B.weight']=scaled_up(weights[up],value,weights[down].shape[0])
   target=output/'SynthP.native.safetensors'
   save_file(normalized,str(target),metadata={'format':'pt','source_sha256':expected,'normalization':'down_up_to_AB_alpha_over_rank_v1'})
   validate_pairs(header(target),base)
  else:
   target=output/filename;shutil.copyfile(path,target)
  manifest[ident]={'file':target.name,'size':target.stat().st_size,'sha256':sha256(target),'sourceSha256':expected,'pairs':len(pairs),**({'alphaMin':min(alphas),'alphaMax':max(alphas)} if alphas else {})}
  del weights
 (output/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
 print(json.dumps(manifest),flush=True)

if __name__=='__main__':
 import sys
 main(*map(Path,sys.argv[1:4]))
