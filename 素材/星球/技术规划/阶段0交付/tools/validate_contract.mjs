import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import Ajv from 'ajv';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => JSON.parse(readFileSync(resolve(root, path), 'utf8'));
const schema = read('spec/runtime-contract.schema.json');
const sample = read('spec/sample-scene.json');
const registry = new Set(read('assets/asset-id-index.json').assets.map(a => a.id));
const validateSchema = new Ajv({ allErrors: true }).compile(schema);

function validate(scene, { production = false } = {}) {
  if (!validateSchema(scene)) return validateSchema.errors.map(e => `${e.dataPath}: ${e.message}`);
  const errors = [];
  const index = (items, label) => {
    const map = new Map();
    for (const item of items) {
      if (map.has(item.id)) errors.push(`duplicate ${label}: ${item.id}`);
      map.set(item.id, item);
    }
    return map;
  };
  const assets = index(scene.assets, 'asset');
  const materials = index(scene.materials, 'material');
  const regions = index(scene.regions, 'region');
  const entities = index(scene.entities, 'entity');
  const nodes = index(scene.navigation.nodes, 'nav node');
  const profiles = index(scene.navigation.profiles, 'nav profile');
  const unit = (vector, label) => {
    if (Math.abs(Math.hypot(...vector) - 1) > 1e-4) errors.push(`non-unit ${label}`);
  };
  for (const a of scene.assets) {
    if (!registry.has(a.id)) errors.push(`asset absent from 66-variant registry: ${a.id}`);
    index(a.anchors, 'anchor'); index(a.ports, 'port');
    for (const id of a.materialIds) if (!materials.has(id)) errors.push(`missing material ${id}`);
    for (const p of a.ports) unit(p.outward, 'port outward');
    for (const anchor of a.anchors) unit(anchor.forward, 'anchor forward');
    if (production) {
      const resource = resolve(root, a.uri);
      if (a.availability !== 'available' || !a.sha256 || !existsSync(resource)) errors.push(`production resource unavailable: ${a.id}`);
      else if (createHash('sha256').update(readFileSync(resource)).digest('hex') !== a.sha256) errors.push(`production resource checksum mismatch: ${a.id}`);
    }
  }
  for (const e of scene.entities) {
    if (!assets.has(e.assetId)) errors.push(`missing entity asset ${e.assetId}`);
    if (!regions.has(e.regionId)) errors.push(`missing entity region ${e.regionId}`);
    if (e.behavior?.navProfileId && !profiles.has(e.behavior.navProfileId)) errors.push(`missing nav profile ${e.behavior.navProfileId}`);
    if (e.support.anchorId && !assets.get(e.assetId)?.anchors.some(a => a.id === e.support.anchorId)) errors.push(`missing support anchor ${e.support.anchorId}`);
  }
  for (const node of scene.navigation.nodes) {
    if (!regions.has(node.regionId)) errors.push(`missing nav region ${node.regionId}`);
    if (node.entityId && !entities.has(node.entityId)) errors.push(`missing nav entity ${node.entityId}`);
    if (node.anchorId && (!node.entityId || !assets.get(entities.get(node.entityId)?.assetId)?.anchors.some(a => a.id === node.anchorId))) errors.push(`missing nav anchor ${node.anchorId}`);
  }
  for (const edge of scene.navigation.edges) {
    if (!nodes.has(edge.from) || !nodes.has(edge.to)) errors.push('missing nav edge endpoint');
  }
  for (const c of scene.connections) {
    const find = (eid, portid) => assets.get(entities.get(eid)?.assetId)?.ports.find(p => p.id === portid);
    const a = find(c.fromEntity, c.fromPort), b = find(c.toEntity, c.toPort);
    if (!a || !b) errors.push('missing module connection port');
    else if (a.kind !== b.kind || Math.abs(a.widthPU - b.widthPU) > c.tolerancePU) errors.push('incompatible module port kind/width');
  }
  unit(scene.environment.wind.direction, 'wind direction');
  return errors;
}

const positive = validate(sample);
if (positive.length) throw new Error('Sample failed: ' + positive.join('; '));
const cases = [
  ['duplicate entity', s => s.entities.push(structuredClone(s.entities[0]))],
  ['missing asset', s => { s.entities[0].assetId = 'unknown_asset'; }],
  ['missing region', s => { s.entities[0].regionId = 'unknown_region'; }],
  ['missing material', s => { s.assets[0].materialIds = ['unknown_material']; }],
  ['missing navigation endpoint', s => { s.navigation.edges[0].to = 'unknown_node'; }],
  ['missing facility anchor', s => { s.navigation.nodes[0].anchorId = 'unknown_anchor'; }],
  ['missing water port', s => { s.connections[0].fromPort = 'unknown_port'; }],
  ['unexpected field', s => { s.entities[0].radialUpp = true; }],
  ['invalid latitude', s => { s.entities[0].location.latitudeDeg = 100; }],
  ['zero scale', s => { s.entities[0].uniformScale = 0; }],
  ['non-unit wind', s => { s.environment.wind.direction = [2, 0, 0]; }],
];
const tests = cases.map(([name, mutate]) => {
  const candidate = structuredClone(sample);mutate(candidate);
  const errors = validate(candidate);
  if (!errors.length) throw new Error('Negative case wrongly accepted: ' + name);
  return { name, status: 'rejected_as_expected', errors };
});
const productionErrors = validate(sample, { production: true });
if (!productionErrors.length) throw new Error('Planned sample incorrectly accepted as production');
tests.push({ name: 'planned assets cannot be production', status: 'rejected_as_expected', errors: productionErrors });
const result = { schemaVersion: '1.0.0', status: 'passed', positiveSample: 'passed', negativeCases: tests,
  limitations: ['Not a physical seam, collision, animation, performance or runtime-host acceptance test.'] };
writeFileSync(resolve(root, 'evidence/capabilities/runtime-contract-validation.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ status: result.status, positive: 1, negativeRejected: tests.length }));
