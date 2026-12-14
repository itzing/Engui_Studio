"""Install pinned public WD SwinV2 artifacts, verifying every hash; no owner data."""
from pathlib import Path
import hashlib,json,os,urllib.request
root=Path("/home/engui/models/wd-swinv2")
manifest=json.loads(Path(__file__).with_name("model-manifest.json").read_text())
root.mkdir(parents=True,exist_ok=True)
for name,metadata in manifest["files"].items():
 dest=root/name
 if dest.exists() and hashlib.sha256(dest.read_bytes()).hexdigest()==metadata["sha256"]:continue
 temp=root/(name+".partial")
 try:
  with urllib.request.urlopen("https://huggingface.co/"+manifest["repository"]+"/resolve/"+manifest["revision"]+"/"+name,timeout=180) as response,temp.open("wb") as stream:
   while chunk:=response.read(1024*1024):stream.write(chunk)
  if temp.stat().st_size!=metadata["bytes"] or hashlib.sha256(temp.read_bytes()).hexdigest()!=metadata["sha256"]:raise RuntimeError("Artifact integrity mismatch")
  os.replace(temp,dest)
 finally:
  temp.unlink(missing_ok=True)
(root/"manifest.json").write_text(json.dumps(manifest,indent=2))
print("Pinned WD SwinV2 artifacts verified.")
