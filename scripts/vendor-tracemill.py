"""Copy only the dependency closure of reviewed CAM entry points. No upstream scripts run."""
from pathlib import Path
import hashlib, json, re, shutil, subprocess, sys

EXPECTED = 'a0cfd4cc2cec5a5316cdf85a7cbe6c05797f6a34'
SEEDS = ['gerber/parser.ts', 'excellon/index.ts', 'toolpath/isolate.ts',
         'toolpath/context.ts', 'toolpath/moves.ts', 'tools/geometry.ts',
         'post/postProcess.ts', 'heightmap/grid.ts', 'heightmap/apply.ts']
repo = Path(sys.argv[1]).resolve()
sha = subprocess.check_output(['git', '-C', str(repo), 'rev-parse', 'HEAD'], text=True).strip()
assert sha == EXPECTED, f'Review the new upstream commit before changing EXPECTED: {sha}'
root = repo / 'src/core'
dest = Path(__file__).resolve().parents[1] / 'src/vendor/tracemill'
seen, external = set(), set()
def visit(p):
    p = p.resolve()
    assert p.is_relative_to(root), p
    if p in seen: return
    seen.add(p)
    for imp in re.findall(r'''(?:from\s+|import\s*)['"]([^'"]+)['"]''', p.read_text()):
        if not imp.startswith('.'):
            external.add(imp)
            continue
        base = p.parent / imp
        target = next((q for q in [base.with_suffix('.ts'), base / 'index.ts'] if q.exists()), None)
        assert target, (p, imp)
        visit(target)
for name in SEEDS: visit(root / name)
assert external == {'clipper2-ts', 'delaunator'}, external
files = []
for p in sorted(seen):
    target = dest / p.relative_to(root)
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(p, target)
    files.append({'path': str(p.relative_to(root)), 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()})
shutil.copyfile(repo / 'LICENSE', dest / 'LICENSE')
(dest / 'UPSTREAM.json').write_text(json.dumps({
    'repository': 'https://github.com/aazriel/pcbtracemill', 'commit': sha,
    'license': 'MIT', 'entryPoints': SEEDS, 'externalImports': sorted(external),
    'modifications': 'None; byte-for-byte source subset', 'files': files
}, indent=2) + '\n')
print(f'{len(files)} core files extracted, external imports: {sorted(external)}')
