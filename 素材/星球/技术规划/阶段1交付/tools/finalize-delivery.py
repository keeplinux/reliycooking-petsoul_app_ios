"""Index the delivered files without rewriting the frozen phase-0 baseline."""
from pathlib import Path
from datetime import datetime, timezone
import hashlib
import json

ROOT = Path.cwd()
P0 = ROOT / '素材/星球/技术规划/阶段0交付'
P1 = ROOT / '素材/星球/技术规划/阶段1交付'

def entry(path, relative_to):
    data = path.read_bytes()
    return {'path': str(path.relative_to(relative_to)), 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}

# Current scope/summary changed; keep historical audit hashes and files intact.
old_path = P0 / 'deliverables-manifest.json'
old = json.loads(old_path.read_text())
old['files'] = [entry(p, P0) for p in sorted(P0.rglob('*')) if p.is_file() and p != old_path and p.name != '.DS_Store' and '__pycache__' not in p.parts]
old['updatedAtUTC'] = datetime.now(timezone.utc).isoformat()
old_path.write_text(json.dumps(old, ensure_ascii=False, indent=2) + '\n')

manifest_path = P1 / 'deliverables-manifest.json'
paths = {p for p in P1.rglob('*') if p.is_file() and p != manifest_path and p.name != '.DS_Store' and '__pycache__' not in p.parts}
paths.update(p for p in (ROOT / 'public/planet-preview').rglob('*') if p.is_file())
paths.update(p for p in (ROOT / 'src/planet-preview').rglob('*') if p.is_file())
paths.update(ROOT / name for name in ['src/views/PlanetPreview.tsx', 'src/views/Settings.tsx', 'src/App.tsx', 'src/nav.ts', 'src/index.css', 'package.json', 'scripts/build-planet-preview.mjs', 'scripts/verify-parity.mjs', 'tests/web/planet-preview.spec.ts', 'tests/ios/UITests/PlanetPreviewUITests.swift'])
manifest = {
    'version': 's1-ios-20261125-v1', 'createdAtUTC': datetime.now(timezone.utc).isoformat(),
    'status': 'phase1_in_progress_first_candidate_ready_for_review',
    'activePlatforms': ['iOS'], 'backlogPlatforms': ['Android', 'HarmonyOS NEXT'],
    'modelCount': 9, 'productionLibraryTarget': {'categories': 34, 'variants': 66},
    'nativeUiPassed': False, 'iPhone13PerformancePassed': False, 'artApproval': 'pending',
    'files': [entry(p, ROOT) for p in sorted(paths)],
    'excluded': ['manifest itself', 'generated .build and native public copies', 'node_modules', 'external xcresult failure bundle'],
}
manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'phase0Files': len(old['files']), 'phase1IndexedFiles': len(manifest['files']), 'status': manifest['status']}))
