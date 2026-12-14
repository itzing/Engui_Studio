"""Install pinned public model vocabulary into the index; prints counts only."""
import csv,hashlib,io,json,sqlite3,sys
from pathlib import Path
root=Path('/home/engui/models/wd-eva02');manifest=json.loads((root/'manifest.json').read_text());raw=(root/'selected_tags.csv').read_bytes()
assert manifest['revision']=='b25b82a03f7282e41aa2f257a52c7583b710bd1c'
assert hashlib.sha256(raw).hexdigest()==manifest['files']['selected_tags.csv']['sha256']
rows=list(csv.DictReader(io.StringIO(raw.decode())));assert len(rows)==10861
categories={'0':'general','4':'character','9':'rating'}
with sqlite3.connect(sys.argv[1]) as db:
 db.executemany('INSERT INTO visual_tag_terms(id,name,normalized,category) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,normalized=excluded.normalized,category=excluded.category',[(i,r['name'],r['name'].lower().replace(' ','_'),categories[r['category']]) for i,r in enumerate(rows)])
print(json.dumps({'installed':len(rows)}))
