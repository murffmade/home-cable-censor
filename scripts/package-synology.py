"""Export source/config only. Never export runtime data, secrets, models or media."""
import hashlib
import json
import pathlib
import zipfile

root = pathlib.Path(__file__).resolve().parents[1]
files = {}
for folder in ['server', 'public', 'roku', 'assets']:
    for file in (root / folder).rglob('*'):
        if file.is_file():
            files[file.relative_to(root).as_posix()] = file.read_bytes()
for name in ['Dockerfile', 'compose.yaml', '.dockerignore', '.env.example', 'package.json', 'package-lock.json', 'TONY-SYNOLOGY.md', 'README.md', 'THIRD_PARTY_NOTICES.md']:
    files[name] = (root / name).read_bytes()
for name in ['elevenlabs-config.js', 'start-censor.js', 'local-scan-worker.py', 'setup-local-scanner.py', 'scanner-requirements.txt', 'violence-context.py', 'clip-model-LICENSE.txt']:
    files['scripts/' + name] = (root / 'scripts' / name).read_bytes()
roku = root / 'dist/home-cable-censor.zip'
if not roku.is_file():
    raise RuntimeError('Run npm run package:roku first.')
files['home-cable-censor.zip'] = roku.read_bytes()
for document in (root / 'docs').rglob('*.md'):
    files[document.relative_to(root).as_posix()] = document.read_bytes()
files['data/.gitkeep'] = b''
files['media/.gitkeep'] = b''
manifest = {'target': 'Synology DS1821+ / linux-amd64', 'files': {name: hashlib.sha256(content).hexdigest() for name, content in files.items()}}
files['BUNDLE-MANIFEST.json'] = json.dumps(manifest, indent=2).encode()
target = root / 'dist/home-cable-censor-synology-ds1821-tony.zip'
with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as archive:
    for name, content in sorted(files.items()):
        archive.writestr(name, content)
with zipfile.ZipFile(target) as archive:
    assert archive.testzip() is None
    assert not any(name.startswith(('media/', 'node_modules/', '.venv-scan/', 'models/', 'output/')) and name != 'media/.gitkeep' for name in archive.namelist())
    assert not any(name in archive.namelist() for name in ['.env', 'parent-password.txt', 'data/library.json', 'data/sources.json'])
print(f'Created {target.name}: {len(files)} files, {target.stat().st_size:,} bytes. Runtime data and secrets excluded; ZIP integrity passed.')
