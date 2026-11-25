import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const start = performance.now();
const source = resolve('output/planets/cat-planet-whitebox.glb');
const data = readFileSync(source);
const gltf = await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
gltf.scene.updateMatrixWorld(true);
const counts = { meshes: 0, lines: 0, objects: 0 };
gltf.scene.traverse(o => { counts.objects++; if (o.isMesh) counts.meshes++; if (o.isLine) counts.lines++; });
const box = new THREE.Box3().setFromObject(gltf.scene, true);
const result = { scope: 'Node.js GLTFLoader CPU parse, no GPU rendering or phone performance', threeRevision: THREE.REVISION,
  source, durationMs: performance.now() - start, ...counts, animations: gltf.animations.length,
  bboxMin: box.min.toArray(), bboxMax: box.max.toArray(), status: 'passed',
  limits: ['Loading proves format/geometry traversal only; shader and GPU compatibility are not tested.'] };
const output = resolve(dirname(fileURLToPath(import.meta.url)), '../evidence/capabilities/whitebox-three-loader.json');
writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
