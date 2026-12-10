"""Carry immutable bundles forward so open browser tabs survive a release."""
import hashlib
import json
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote

origin = 'https://app.resolutionleague.com/'
root = Path('dist')
manifest = 'release-assets.json'

def fetch(path):
    return subprocess.check_output(['curl', '--globoff', '--fail', '--silent', '--show-error',
                                    '--retry', '3', '--max-time', '60', origin + quote(path)])

def digest(data):
    return hashlib.sha256(data).hexdigest()

if sys.argv[1:] == ['verify']:
    paths = {'sign-in': 'index.html', manifest: manifest, 'desktop.css': 'desktop.css'}
    for path in re.findall(r'<script[^>]+src="(/_expo/[^"]+)"', (root / 'index.html').read_text()):
        paths[path[1:]] = path[1:]
    for remote, local in paths.items():
        expected = (root / local).read_bytes()
        for attempt in range(7):
            if fetch(remote) == expected:
                break
            if attempt == 6:
                raise SystemExit(f'Live release mismatch: {local}')
            time.sleep(5)
    sys.exit(0)

raw = fetch(manifest)
# Before the first automated release the SPA fallback serves its HTML here.
previous = (json.loads(Path('scripts/release/initial-web-assets.json').read_text())
            if raw.lstrip().lower().startswith(b'<!doctype html') else json.loads(raw))

def retain(item):
    name, expected = item
    if (not name.startswith(('assets/', '_expo/static/js/web/')) or
        any(part in ('', '.', '..') for part in name.split('/')) or
        not re.fullmatch(r'[a-f0-9]{64}', expected)):
        raise ValueError(f'Invalid asset manifest entry: {name}')
    path = root / name
    data = path.read_bytes() if path.exists() else fetch(name)
    if digest(data) != expected:
        raise ValueError(f'Immutable asset mismatch: {name}')
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

with ThreadPoolExecutor(max_workers=8) as pool:
    list(pool.map(retain, previous.items()))
assets = {p.relative_to(root).as_posix(): digest(p.read_bytes())
          for sub in ('assets', '_expo/static/js/web') for p in sorted((root / sub).rglob('*')) if p.is_file()}
(root / manifest).write_text(json.dumps(assets, sort_keys=True))
print(f'Prepared {len(assets)} immutable assets')
