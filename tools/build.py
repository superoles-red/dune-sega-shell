#!/usr/bin/env python3
"""Build the public Dune shell, or package the pinned legacy site locally."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import zipfile

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / 'web'
PUBLIC_SPECIAL = {
    'app.webmanifest', 'package-versions.json', 'CREDITS.txt',
    'base-prototype/layout.mjs',
    'icons/dune-180.png', 'icons/dune-192.png', 'icons/dune-512.png',
}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def encode(data):
    return (json.dumps(data, ensure_ascii=False, sort_keys=True, indent=2) + '\n').encode()


def public_file(name):
    path = PurePosixPath(name)
    return (name in PUBLIC_SPECIAL
            or name in profile_paths()
            or len(path.parts) == 1 and path.suffix in {'.js', '.mjs', '.css', '.html'}
            or len(path.parts) == 2 and path.parts[0] == 'licenses' and path.suffix in {'.txt', '.md'})


def profile_paths():
    return [spec['path'] for spec in load_versions().values()]


def load_versions():
    return json.loads((WEB / 'package-versions.json').read_bytes())


def profile_files():
    profile = json.loads((WEB / 'package-profile.json').read_bytes())
    return profile['files']


def build_shell(output):
    output = output.resolve()
    if output.exists() and any(output.iterdir()):
        raise ValueError(f'Output directory is not empty: {output}')
    private = set()
    versions = load_versions()
    if versions.get('1.0') != {'path': 'package-profile.json', 'id': 'f127fd4b5755fce629de937fc9c37e3dcf1b21295a13a8568c7d864166ebcec0'}:
        raise ValueError('The 1.0 package profile must remain supported')
    if digest((WEB / 'package-profile.json').read_bytes()) != '69129aa1553a2509899724631a499f1fb83920b41c45dc21d27ee0e4de671fe4':
        raise ValueError('The 1.0 package profile changed')
    for spec in versions.values():
        profile = json.loads((WEB / spec['path']).read_bytes())
        if profile['id'] != spec['id']:
            raise ValueError('Invalid Dune package profile: ' + spec['path'])
        private.update(profile['files'])
    payload = {}
    for file in sorted(WEB.rglob('*')):
        if file.is_dir():
            continue
        name = file.relative_to(WEB).as_posix()
        if file.is_symlink() or not public_file(name) or name in private:
            raise ValueError(f'Unexpected public file: {name}')
        payload[name] = file.read_bytes()
    payload['.nojekyll'] = b''
    if any(b'data:image/png;base64,' in data or b'data:application/wasm' in data
           for name, data in payload.items() if PurePosixPath(name).suffix in {'.html', '.js', '.mjs', '.css'}):
        raise ValueError('Embedded image or WASM in public code')
    worker = payload['service-worker.js']
    precache = [
        {'path': name, 'bytes': len(data), 'sha256': digest(data)}
        for name, data in sorted(payload.items())
        if name not in ('service-worker.js', '.nojekyll', 'update.html', 'update-game.mjs')
    ]
    version = digest(worker + encode(precache))
    for placeholder, replacement in (
        (b'__DUNE_CACHE_VERSION__', version.encode()),
        (b'/*__DUNE_PRECACHE__*/ []', json.dumps(precache, separators=(',', ':')).encode()),
    ):
        if worker.count(placeholder) != 1:
            raise ValueError('Invalid service worker template')
        worker = worker.replace(placeholder, replacement)
    payload['service-worker.js'] = worker
    payload['release.json'] = encode({'version': 1, 'buildId': version})
    for name, data in payload.items():
        target = output / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    print(f'Public shell {version}, {len(payload)} files')


def build_package(source, output):
    entries = {}
    for name, spec in sorted(profile_files().items()):
        data = (source / name).read_bytes()
        if len(data) != spec['bytes'] or digest(data) != spec['sha256']:
            raise ValueError(f'Legacy site file differs from the pinned build: {name}')
        entries[name] = data
    with zipfile.ZipFile(output, 'x') as archive:
        for name, data in entries.items():
            archive.writestr(zipfile.ZipInfo(name), data)
    print(f'Personal ZIP, {len(entries)} files, {output.stat().st_size} bytes')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest='mode', required=True)
    shell = modes.add_parser('shell')
    shell.add_argument('output', type=Path)
    package = modes.add_parser('package')
    package.add_argument('source', type=Path)
    package.add_argument('output', type=Path)
    args = parser.parse_args()
    if args.mode == 'shell':
        build_shell(args.output)
    else:
        build_package(args.source, args.output)
