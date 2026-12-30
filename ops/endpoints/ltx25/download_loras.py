"""Download immutable LoRA sources at build time only; verify size and checksum."""
import hashlib,json,sys,urllib.request
from pathlib import Path

def main(destination):
 destination.mkdir(parents=True,exist_ok=True)
 manifest=json.loads((Path(__file__).parent/'loras.lock.json').read_text())
 for item in manifest['files']:
  target=destination/item['file'];temporary=target.with_suffix('.partial')
  request=urllib.request.Request('https://huggingface.co/'+manifest['repo']+'/resolve/'+manifest['revision']+'/'+item['file'])
  h=hashlib.sha256();size=0
  with urllib.request.urlopen(request,timeout=90) as response,temporary.open('wb') as output:
   while chunk:=response.read(8*1024*1024):
    size+=len(chunk)
    if size>item['size']:raise ValueError('Adapter size exceeded')
    h.update(chunk);output.write(chunk)
  if size!=item['size'] or h.hexdigest()!=item['sha256']:raise ValueError('Adapter checksum mismatch')
  temporary.replace(target)

if __name__=='__main__':main(Path(sys.argv[1]))
