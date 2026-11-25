from pathlib import Path
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
import math
import struct
import subprocess
import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[1]
ROOT = next(p for p in OUT.parents if (p / 'package.json').exists())
PLANET = ROOT / '素材/星球'
CAT = PLANET / '元素素材/图示审核'
catalog = json.loads((CAT / 'catalog.json').read_text())
files = []


def record(path, reference_id, kind, revision=None):
    data = path.read_bytes()
    item = {'id': reference_id, 'kind': kind, 'path': str(path.relative_to(ROOT)),
            'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest(), 'revision': revision}
    if path.suffix == '.png':
        with Image.open(path) as im:
            item.update(width=im.width, height=im.height, mode=im.mode)
    files.append(item)
    return item


for name in ['正面', '背面火山', '左面', '右面', '北极', '南极']:
    record(PLANET / (name + '.png'), 'planet-' + name, 'approved-overall')
record(PLANET / '世界地图.png', 'world-map', 'approved-map')
for a in catalog['assets']:
    item = record(CAT / a['file'], 'board-' + a['id'], 'approved-element-board', a.get('revision', 1))
    assert item['sha256'] == a['sha256'], a['id']
    item.update(categoryId=a['id'], approvedStatus=a['status'], registeredVariants=a['variants'])
    if 'previousReview' in a:
        item['supersedes'] = str((CAT / a['previousReview']['file']).relative_to(ROOT))
white = record(ROOT / 'output/planets/cat-planet-whitebox.glb', 'whitebox', 'approved-geometry')
record(ROOT / 'output/pdf/猫咪星球-已审核通过素材册.pdf', 'approved-book', 'reference-document')
record(CAT / 'catalog.json', 'catalog-source', 'source-catalog')
record(PLANET / '审核定稿清单.json', 'approved-index', 'source-index')
for name in ['package.json', 'package-lock.json', 'capacitor.config.ts', 'src/index.css', 'src/components/HomeScene.tsx',
             'src/sceneLoop.ts', 'android/variables.gradle', 'android/gradle/wrapper/gradle-wrapper.properties',
             'harmony/build-profile.json5', 'harmony/web-manifest.json', 'ios/App/CapApp-SPM/Package.swift']:
    if (ROOT / name).exists():
        record(ROOT / name, 'code-' + name.replace('/', ':'), 'code-baseline')
manifest = {'schemaVersion': '1.0.0', 'recordedAtUTC': datetime.now(timezone.utc).isoformat(),
            'approvedOn': '2026-11-25', 'approvalSource': '用户确认全部通过，随后授权执行阶段0',
            'gitHead': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip(),
            'gitDirtyNote': '本轮开始前 output/ 和 素材/星球/ 已为未跟踪目录；不自动提交。',
            'counts': {'overallImages': 6, 'mapImages': 1, 'elementBoards': 34, 'registeredVariants': sum(a['variants'] for a in catalog['assets'])},
            'files': files}
(OUT / 'baseline/manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')

blob = (ROOT / white['path']).read_bytes()
magic, version, length = struct.unpack_from('<III', blob)
assert magic == 0x46546C67 and version == 2 and length == len(blob)
offset, model, binary = 12, None, None
while offset < len(blob):
    size, kind = struct.unpack_from('<II', blob, offset)
    offset += 8
    chunk = blob[offset:offset + size]
    if kind == 0x4E4F534A:
        model = json.loads(chunk.rstrip(b' \x00'))
    elif kind == 0x004E4942:
        binary = chunk
    offset += size
assert model is not None and binary is not None
components = {5120: np.int8, 5121: np.uint8, 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
widths = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
cache = {}


def accessor(index):
    if index in cache:
        return cache[index]
    a = model['accessors'][index]
    assert 'sparse' not in a, 'sparse accessor requires explicit audit support'
    v = model['bufferViews'][a['bufferView']]
    assert v.get('buffer', 0) == 0
    dtype = np.dtype(components[a['componentType']])
    count, width = a['count'], widths[a['type']]
    offset = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = v.get('byteStride', width * dtype.itemsize)
    result = np.ndarray((count, width), dtype=dtype, buffer=binary, offset=offset, strides=(stride, dtype.itemsize))
    cache[index] = result
    return result


def local(n):
    if 'matrix' in n:
        return np.array(n['matrix']).reshape(4, 4, order='F')
    x, y, z, w = n.get('rotation', [0, 0, 0, 1])
    r = np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
                  [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
                  [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])
    m = np.eye(4)
    m[:3, :3] = r @ np.diag(n.get('scale', [1, 1, 1]))
    m[:3, 3] = n.get('translation', [0, 0, 0])
    return m


geometry = []
hashes = Counter()
for index, mesh in enumerate(model['meshes']):
    triangles = vertices = degenerate = nonfinite = missing_normal = missing_uv = line_segments = 0
    for p in mesh['primitives']:
        positions = accessor(p['attributes']['POSITION'])
        vertices += len(positions)
        nonfinite += int((~np.isfinite(positions)).sum())
        missing_normal += int('NORMAL' not in p['attributes'])
        missing_uv += int('TEXCOORD_0' not in p['attributes'])
        indices = accessor(p['indices']).ravel() if 'indices' in p else np.arange(len(positions))
        assert indices.max(initial=0) < len(positions)
        mode = p.get('mode', 4)
        if mode == 4:
            assert len(indices) % 3 == 0
            triangles += len(indices) // 3
            corners = positions[indices.reshape(-1, 3)].astype(np.float64)
            areas = np.linalg.norm(np.cross(corners[:, 1]-corners[:, 0], corners[:, 2]-corners[:, 0]), axis=1)
            degenerate += int((areas < 1e-12).sum())
        elif mode == 1:
            assert len(indices) % 2 == 0
            line_segments += len(indices) // 2
        else:
            raise ValueError(f'unhandled primitive mode: {mode}')
        h = hashlib.sha256()
        for semantic, ai in sorted(p['attributes'].items()):
            h.update(semantic.encode());h.update(accessor(ai).tobytes())
        h.update(indices.tobytes());h.update(str(p.get('material')).encode())
        hashes[h.hexdigest()] += 1
    geometry.append({'mesh': index, 'triangles': triangles, 'lineSegments': line_segments, 'vertices': vertices,
                     'nearZeroAreaTriangles': degenerate, 'nonfinitePositionComponents': nonfinite,
                     'primitivesWithoutNormal': missing_normal, 'primitivesWithoutUV': missing_uv})

worlds, mesh_nodes = {}, []
minimum, maximum = np.full(3, np.inf), np.full(3, -np.inf)
radius_min, radius_max = np.inf, 0
mirrored, nonuniform = [], []


def visit(index, parent):
    global minimum, maximum, radius_min, radius_max
    node = model['nodes'][index]
    m = parent @ local(node)
    worlds[index] = m
    if 'mesh' in node:
        mesh_nodes.append(index)
        scales = np.linalg.norm(m[:3, :3], axis=0)
        if np.linalg.det(m[:3, :3]) < 0:
            mirrored.append(index)
        if scales.max()-scales.min() > 1e-5:
            nonuniform.append(index)
        for p in model['meshes'][node['mesh']]['primitives']:
            xyz = accessor(p['attributes']['POSITION']) @ m[:3, :3].T + m[:3, 3]
            minimum = np.minimum(minimum, xyz.min(axis=0));maximum = np.maximum(maximum, xyz.max(axis=0))
            radii = np.linalg.norm(xyz, axis=1)
            radius_min = min(radius_min, radii.min());radius_max = max(radius_max, radii.max())
    for child in node.get('children', []):
        visit(child, m)


for root in model['scenes'][model.get('scene', 0)]['nodes']:
    visit(root, np.eye(4))
counts = Counter(model['nodes'][i]['mesh'] for i in mesh_nodes)
base = accessor(model['meshes'][0]['primitives'][0]['attributes']['POSITION'])
base_radii = np.linalg.norm(base, axis=1)
tree_candidates = []
for i, n in enumerate(model['nodes']):
    children = n.get('children', [])
    if len(children) != 12:
        continue
    child = model['nodes'][children[0]]
    if 'mesh' not in child or not np.allclose(local(child)[:3, 3], [0, .13, 0], atol=1e-5):
        continue
    m = worlds[i];origin = m[:3, 3];up = m[:3, 1]
    dot = np.dot(origin/np.linalg.norm(origin), up/np.linalg.norm(up))
    tree_candidates.append({'node': i, 'root': origin.tolist(), 'radialUpErrorDegrees': math.degrees(math.acos(float(np.clip(dot, -1, 1))))})
audit = {'schemaVersion': '1.0.0', 'sourceSha256': white['sha256'], 'format': model['asset'],
         'fileBytes': len(blob), 'externalDependencies': [x.get('uri') for k in ['buffers', 'images'] for x in model.get(k, []) if x.get('uri')],
         'nodeCount': len(model['nodes']), 'reachableNodeCount': len(worlds), 'meshDefinitions': len(geometry),
         'meshNodeInstances': len(mesh_nodes), 'primitiveDefinitions': sum(len(m['primitives']) for m in model['meshes']),
         'trianglesMeshDefinitions': sum(x['triangles'] for x in geometry),
         'trianglesExpandedInstances': sum(geometry[k]['triangles'] * v for k, v in counts.items()),
         'lineSegmentsExpandedInstances': sum(geometry[k]['lineSegments'] * v for k, v in counts.items()),
         'verticesMeshDefinitions': sum(x['vertices'] for x in geometry),
         'materials': model.get('materials', []), 'textures': len(model.get('textures', [])),
         'animations': len(model.get('animations', [])), 'skins': len(model.get('skins', [])),
         'bboxMin': minimum.tolist(), 'bboxMax': maximum.tolist(),
         'bboxCenter': ((minimum+maximum)/2).tolist(), 'radialExtentFromOrigin': [float(radius_min), float(radius_max)],
         'baseSphere': {'meshIndex': 0, 'radiusMin': float(base_radii.min()), 'radiusMax': float(base_radii.max()),
                        'center': [0, 0, 0], 'inferredFrom': 'first spherical mesh and whitebox preview origin'},
         'nearZeroAreaTrianglesMeshDefinitions': sum(x['nearZeroAreaTriangles'] for x in geometry),
         'nonfinitePositionComponents': sum(x['nonfinitePositionComponents'] for x in geometry),
         'primitivesWithoutNormal': sum(x['primitivesWithoutNormal'] for x in geometry),
         'primitivesWithoutUV': sum(x['primitivesWithoutUV'] for x in geometry),
         'mirroredMeshNodes': len(mirrored), 'nonuniformScaledMeshNodes': len(nonuniform),
         'uniqueGeometryMaterialFingerprints': len(hashes), 'duplicatedGeometryMaterialDefinitions': sum(v-1 for v in hashes.values()),
         'treeCandidateRadialCheck': {'method': '12-child tree group and trunk offset [0,0.13,0]; structural heuristic, not semantic IDs',
                                      'count': len(tree_candidates), 'maxErrorDegrees': max((t['radialUpErrorDegrees'] for t in tree_candidates), default=None),
                                      'samples': tree_candidates[:8]},
         'semanticRegions': {'status': 'not_tagged', 'note': 'generic mesh names; no stable forest/desert/volcano/pole IDs in source'},
         'runtimeDrawCalls': None, 'runtimeDrawCallsStatus': 'not_measured; mesh count is not draw calls',
         'limitations': ['未运行完整 glTF Validator', '未自动证明全局无穿插/无 UV 拉伸', '树木结构识别不替代逐区域视觉验收',
                         '基础球体半径不等于包围盒半径；地形与树冠自然凸起另计', '源预览灯光跟随相机；生产场景须按固定世界主光重新验收']}
(OUT / 'baseline/whitebox-audit.json').write_text(json.dumps(audit, ensure_ascii=False, indent=2)+'\n')
(OUT / 'baseline/mesh-audit.json').write_text(json.dumps(geometry, ensure_ascii=False, indent=2)+'\n')
print(json.dumps({k: audit[k] for k in ['nodeCount','meshDefinitions','meshNodeInstances','trianglesMeshDefinitions','trianglesExpandedInstances','baseSphere','bboxMin','bboxMax','nearZeroAreaTrianglesMeshDefinitions','primitivesWithoutUV','treeCandidateRadialCheck']}, ensure_ascii=False))
