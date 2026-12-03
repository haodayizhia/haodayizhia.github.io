"""Package tracked monthly float32 data for Pages. Standard library only."""
from pathlib import Path
import gzip
import hashlib
import json
import os
import secrets
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'data-source/market-atlas'
TARGET = ROOT / 'resources/market-atlas/data'


def make_staging_dir(parent, prefix):
    """Create a sibling staging directory that inherits normal parent permissions.

    Avoid tempfile.mkdtemp() here: Python 3.12+ applies a restrictive 0700 ACL
    without inheritance on Windows, which persists after os.replace() and can
    make later Git checkouts unreadable across elevated/non-elevated shells.
    """
    parent.mkdir(parents=True, exist_ok=True)
    for _ in range(100):
        candidate = parent / f'{prefix}{secrets.token_hex(6)}'
        try:
            candidate.mkdir()
            return candidate
        except FileExistsError:
            continue
    raise RuntimeError(f'Could not create staging directory under {parent}')


def replace_directory(staged, target):
    """Switch only a validated dataset, restoring the previous one if rename fails."""
    backup = target.with_name(target.name + '.previous')
    if backup.exists():
        raise RuntimeError(f'Previous interrupted update needs review: {backup}')
    existed = target.exists()
    if existed:
        os.replace(target, backup)
    try:
        os.replace(staged, target)
    except BaseException:
        if existed:
            os.replace(backup, target)
        raise
    if existed:
        shutil.rmtree(backup)


def package(source=SOURCE, target=TARGET):
    manifest_path = source / 'manifest.json'
    if not manifest_path.exists():
        raise RuntimeError('MarketAtlas source data is missing; run scripts/market_atlas/update.py first.')
    meta = json.loads(manifest_path.read_text(encoding='utf-8'))
    if meta.get('format') != 1 or len(meta.get('fields', [])) != 9:
        raise ValueError('Unsupported MarketAtlas data format.')
    # Full-history industry bundles already contain every stock field; keep only one
    # copy in the published site, while the source retains monthly files for Git deltas.
    industry_storage = (meta['fields'] == ['close', 'amount', 'turnover', 'ma20', 'quoted', 'open', 'high', 'low', 'volume']
                        and bool(meta.get('quality')) and all('industry' in stock for stock in meta['stocks']))
    staging = make_staging_dir(target.parent, '.atlas-package-')
    try:
        chunks = []
        position = 0
        for entry in meta['chunks']:
            name = entry['file']
            if Path(name).name != name or not name.endswith('.bin'):
                raise ValueError('Invalid source chunk path.')
            raw = (source / name).read_bytes()
            digest = hashlib.sha256(raw).hexdigest()
            if entry['start'] != position or len(raw) != entry['count'] * len(meta['stocks']) * 9 * 4 or digest != entry['sha256']:
                raise ValueError('MarketAtlas chunk integrity check failed: ' + name)
            if not industry_storage:
                filename = Path(name).stem + '.' + digest[:16] + '.bin.gz'
                zipped = gzip.compress(raw, compresslevel=6, mtime=0)
                (staging / filename).write_bytes(zipped)
                chunks.append(dict(entry, file=filename, bytes=len(zipped)))
            position += entry['count']
        if position != len(meta['dates']):
            raise ValueError('MarketAtlas trading days are incomplete.')
        meta['chunks'] = chunks
        if industry_storage:
            meta['storage'] = 'industries'
            node = shutil.which('node')
            if not node:
                raise RuntimeError('Node.js is required to build the precomputed market and industry assets.')
            info = subprocess.check_output([node, str(ROOT / 'scripts/market_atlas/build_recent.cjs'), str(source), str(staging)], text=True)
            meta.update(json.loads(info))
        (staging / 'manifest.json').write_text(json.dumps(meta, ensure_ascii=False, separators=(',', ':'), allow_nan=False) + '\n', encoding='utf-8')
        replace_directory(staging, target)
        total = sum(f.stat().st_size for f in target.glob('*.gz'))
        print(f'MarketAtlas: {len(meta["stocks"]):,} stocks, {len(meta["dates"])} sessions, {total/1024**2:.1f} MiB published; through {meta["dates"][-1]}.')
    finally:
        if staging.exists():
            shutil.rmtree(staging)
    return meta


if __name__ == '__main__':
    package()
