#!/usr/bin/env python3
"""Copy an isolated source tree without confusing route names with production data.

Usage: build_snapshot.py REPOSITORY DESTINATION
The destination must not exist. Known production data roots, environment files and build caches are excluded.
"""
from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import sys

SOURCE_ROOTS = {'src', 'tests', 'docs', 'prisma', 'public', 'backlog', 'scripts', 'types', 'ops'}
DATA_ROOTS = ('public/uploads', 'public/generations', 'public/results', 'public/batch-cards', 'prisma/db', 'prisma/backups')
BUILD_PARTS = {'.git', 'node_modules', '.next', '__pycache__', '.venv'}

def include_path(name):
    p = Path(name)
    if not name or p.is_absolute() or '..' in p.parts:
        return False
    if any(part in BUILD_PARTS or part.startswith('.env') for part in p.parts):
        return False
    if any(p == Path(root) or Path(root) in p.parents for root in DATA_ROOTS):
        return False
    if len(p.parts) > 1 and p.parts[0] not in SOURCE_ROOTS:
        return False
    return p.suffix not in {'.db', '.sqlite', '.sqlite3', '.log', '.tsbuildinfo'} and not p.name.endswith(('-wal', '-shm'))

def create_snapshot(repo, destination):
    repo = Path(repo).resolve()
    destination = Path(destination).resolve()
    if destination.exists():
        raise ValueError('Snapshot destination already exists')
    names = subprocess.check_output(['git', '-c', f'safe.directory={repo}', 'ls-files', '-c', '-o', '--exclude-standard', '-z'], cwd=repo).decode().split('\0')
    destination.mkdir(parents=True)
    manifest = {}
    for name in sorted(set(names)):
        if not include_path(name):
            continue
        source = repo / name
        if not source.is_file() or source.is_symlink() or not source.resolve().is_relative_to(repo):
            continue
        target = destination / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, target)
        manifest[name] = hashlib.sha256(source.read_bytes()).hexdigest()
    route_names = {str(p.relative_to(repo)) for p in (repo / 'src/app').rglob('route.ts')}
    missing = sorted(route_names - set(manifest))
    if missing:
        raise ValueError('Snapshot omitted route handlers: ' + ', '.join(missing))
    return manifest

def verify_route_manifest(source_root, build_root):
    app = Path(source_root) / 'src/app'
    manifest = json.loads((Path(build_root) / 'server/app-paths-manifest.json').read_text())
    expected = {'/' + str(p.relative_to(app).with_suffix('')) for p in app.rglob('route.ts')}
    missing = sorted(expected - set(manifest))
    if missing:
        raise ValueError('Build omitted route handlers: ' + ', '.join(missing))
    return len(expected)

if __name__ == '__main__':
    manifest = create_snapshot(sys.argv[1], sys.argv[2])
    print(json.dumps(manifest, indent=2))
