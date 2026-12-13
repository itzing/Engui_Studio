"""Build-time only pinned model retrieval. Never called by the worker."""
import hashlib,json,subprocess,shutil
from pathlib import Path
root=Path(__file__).parent
lock=json.loads((root/'weights.lock.json').read_text())
dest=root/'.models';dest.mkdir(exist_ok=True)
assert shutil.disk_usage(dest).free>45*1024**3
for f in lock['files']:
 p=dest/f['name']
 if not p.exists():
  part=p.with_suffix('.partial')
  url='https://huggingface.co/'+lock['repo']+'/resolve/'+lock['revision']+'/'+f['file']
  subprocess.run(['curl','-fL','--retry','5','--retry-delay','3','--connect-timeout','30','--max-time','7200','--continue-at','-','--output',str(part),url],check=True)
  assert part.stat().st_size==f['size']
  h=hashlib.sha256()
  with part.open('rb') as stream:
   for block in iter(lambda:stream.read(8*1024*1024),b''):h.update(block)
  assert h.hexdigest()==f['sha256']
  part.rename(p)
 print('VERIFIED',f['name'],f['size'],flush=True)
