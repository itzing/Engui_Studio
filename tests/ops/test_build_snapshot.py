import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('snapshot', Path(__file__).resolve().parents[2] / 'ops/build_snapshot.py')
snapshot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(snapshot)

class SnapshotTests(unittest.TestCase):
    def test_isolated_copy_keeps_runtime_routes_and_excludes_only_actual_data_roots(self):
        with tempfile.TemporaryDirectory() as temporary:
            base = Path(temporary); repo = base / 'repo'; repo.mkdir()
            subprocess.run(['git', 'init', '-q', str(repo)], check=True)
            keep = ['src/app/generations/[...file]/route.ts', 'src/app/api/lora/uploads/route.ts', 'src/app/api/mcp/uploads/[token]/route.ts', 'src/lib/db/client.ts', 'public/logo.svg', 'package.json']
            omit = ['public/generations/test.png', 'public/uploads/test.png', 'public/results/test.mp4', 'public/batch-cards/test.png', 'prisma/db/database.db', 'prisma/backups/test.db', '.env.local', 'node_modules/test.js', 'tmp/test.json']
            for name in keep + omit:
                path = repo / name; path.parent.mkdir(parents=True, exist_ok=True); path.write_text('synthetic fixture')
            destination = base / 'snapshot'
            manifest = snapshot.create_snapshot(repo, destination)
            self.assertEqual(set(manifest), set(keep))
            for name in keep: self.assertEqual((destination / name).read_text(), 'synthetic fixture')
            for name in omit: self.assertFalse((destination / name).exists())

    def test_missing_runtime_route_blocks_deployment_manifest_check(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary); route = root / 'src/app/generations/[...file]/route.ts'
            route.parent.mkdir(parents=True); route.write_text('synthetic fixture')
            compiled = root / '.next/server/app-paths-manifest.json'; compiled.parent.mkdir(parents=True)
            compiled.write_text('{}')
            with self.assertRaisesRegex(ValueError, 'generations'): snapshot.verify_route_manifest(root, root / '.next')
            compiled.write_text(json.dumps({'/generations/[...file]/route': 'app/generations/[...file]/route.js'}))
            self.assertEqual(snapshot.verify_route_manifest(root, root / '.next'), 1)

if __name__ == '__main__': unittest.main()
