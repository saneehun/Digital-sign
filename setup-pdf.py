"""Build a self-contained application from exact npm package versions."""
from pathlib import Path, PurePosixPath
import hashlib, json, shutil, subprocess, tarfile, tempfile

root = Path(__file__).resolve().parent
out = root / 'dist'
if out.exists():
    shutil.rmtree(out)
out.mkdir()
for name in ('index.html', 'sw.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'):
    shutil.copy2(root / name, out / name)
vendor = out / 'vendor'
vendor.mkdir()
records = []
packages = [
    ('pdf-lib', '1.17.1', {'dist/pdf-lib.min.js': 'pdf-lib.min.js', 'LICENSE.md': 'licenses/pdf-lib-LICENSE.md'}),
    ('pdfjs-dist', '4.10.38', {'legacy/build/pdf.mjs': 'pdf.mjs', 'legacy/build/pdf.worker.mjs': 'pdf.worker.mjs', 'LICENSE': 'licenses/pdfjs-LICENSE'}),
]
with tempfile.TemporaryDirectory() as temp:
    for name, version, mapping in packages:
        result = subprocess.run(['npm', 'pack', name+'@'+version, '--ignore-scripts', '--json', '--registry=https://registry.npmjs.org', '--pack-destination', temp], check=True, capture_output=True, text=True)
        meta = json.loads(result.stdout)[0]
        if meta['name'] != name or meta['version'] != version:
            raise RuntimeError('Unexpected package version')
        records.append({'name':name,'version':version,'integrity':meta['integrity']})
        with tarfile.open(Path(temp) / meta['filename'], 'r:gz') as archive:
            for member in archive.getmembers():
                if not member.isfile() or not member.name.startswith('package/'):
                    continue
                rel = member.name[len('package/'):]
                target = mapping.get(rel)
                if name == 'pdfjs-dist' and rel.startswith(('cmaps/', 'standard_fonts/')):
                    target = rel
                if target is None:
                    continue
                parts = PurePosixPath(target).parts
                if '..' in parts or target.startswith('/'):
                    raise RuntimeError('Unsafe archive path')
                dest = vendor / target
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(archive.extractfile(member).read())
for required in ('pdf-lib.min.js','pdf.mjs','pdf.worker.mjs','licenses/pdf-lib-LICENSE.md','licenses/pdfjs-LICENSE'):
    if not (vendor / required).is_file():
        raise RuntimeError('Missing '+required)
for directory in ('cmaps','standard_fonts'):
    if not any((vendor / directory).glob('*')):
        raise RuntimeError('Missing '+directory)
assets = sorted(p.relative_to(out).as_posix() for p in vendor.rglob('*') if p.is_file())
(out / 'vendor-assets.json').write_text(json.dumps(assets), encoding='utf-8')
(out / 'vendor-integrity.json').write_text(json.dumps({'packages':records,'sha256':{p:hashlib.sha256((out/p).read_bytes()).hexdigest() for p in assets}},indent=2),encoding='utf-8')
print('Built dist with',len(assets),'local PDF assets')
