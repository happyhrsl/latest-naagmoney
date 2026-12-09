#!/usr/bin/env bun
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';

type Slot = { region: string; regionSlug: string; slot: string; publicHost: string };
type FleetConfig = { slots: Slot[] };

const ROOT = process.cwd();
const CONFIG_PATH = resolve(ROOT, '../deploy/k8s/fleet-slots.json');
const TEMPLATE_PATH = resolve(ROOT, '../deploy/k8s/game-server-slot.yaml.tmpl');
const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const outputIndex = args.indexOf('--output');
const outputPath = outputIndex >= 0 && args[outputIndex + 1] ? resolve(ROOT, args[outputIndex + 1]) : null;

const fail = (message: string): never => {
  console.error('❌ ' + message);
  process.exit(1);
};

if (!existsSync(CONFIG_PATH)) fail('missing fleet config: ' + CONFIG_PATH);
if (!existsSync(TEMPLATE_PATH)) fail('missing slot template: ' + TEMPLATE_PATH);

let config: FleetConfig;
try {
  config = JSON.parse(readFileSync(CONFIG_PATH, 'utf8')) as FleetConfig;
} catch (error) {
  fail('invalid JSON in fleet-slots.json: ' + (error instanceof Error ? error.message : String(error)));
}

if (!Array.isArray(config.slots) || config.slots.length === 0) fail('fleet config must contain at least one slot');

const required = ['region', 'regionSlug', 'slot', 'publicHost'] as const;
const seenIds = new Set<string>();
const seenHosts = new Set<string>();

for (const [index, slot] of config.slots.entries()) {
  for (const key of required) {
    if (typeof slot[key] !== 'string' || slot[key].trim() === '') fail('slot ' + (index + 1) + ': ' + key + ' is required');
  }
  if (!/^[a-z0-9-]+$/.test(slot.regionSlug)) fail('slot ' + (index + 1) + ': regionSlug must use lowercase letters, digits and hyphens');
  if (!/^[a-z0-9-]+$/.test(slot.slot)) fail('slot ' + (index + 1) + ': slot must use lowercase letters, digits and hyphens');

  const serverId = 'game-server-' + slot.regionSlug + '-' + slot.slot;
  const publicHost = slot.publicHost.toLowerCase();

  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(publicHost) || publicHost.includes('..')) {
    fail('slot ' + (index + 1) + ': invalid publicHost: ' + slot.publicHost);
  }
  if (seenIds.has(serverId)) fail('duplicate SERVER_ID: ' + serverId);
  if (seenHosts.has(publicHost)) fail('duplicate PUBLIC_HOST: ' + publicHost);
  seenIds.add(serverId);
  seenHosts.add(publicHost);
}

const template = readFileSync(TEMPLATE_PATH, 'utf8').trim();
const rendered = config.slots.map((slot) =>
  template
    .replaceAll('${REGION_SLUG}', slot.regionSlug)
    .replaceAll('${SLOT}', slot.slot)
    .replaceAll('${REGION}', slot.region)
    .replaceAll('${RELEASE_TAG}', '__RELEASE_TAG__')
    .replaceAll('${PUBLIC_HOST}', slot.publicHost)
).join('\n---\n') + '\n';

const renderedIds = [...rendered.matchAll(/name:\s+game-server-([a-z0-9-]+)-([a-z0-9-]+)/g)].map(
  match => 'game-server-' + match[1] + '-' + match[2]
);
const renderedHosts = [...rendered.matchAll(/PUBLIC_HOST\n\s+value:\s+"([^"]+)"/g)].map(match => match[1]);

const expectedIds = new Set(config.slots.map((slot) => 'game-server-' + slot.regionSlug + '-' + slot.slot));
const expectedHosts = new Set(config.slots.map((slot) => slot.publicHost.toLowerCase()));
const actualIds = new Set(renderedIds);
const actualHosts = new Set(renderedHosts.map((host) => host.toLowerCase()));
if (actualIds.size !== expectedIds.size || [...expectedIds].some((id) => !actualIds.has(id))) {
  fail('rendered SERVER_ID set does not exactly match fleet inventory');
}
if (actualHosts.size !== expectedHosts.size || [...expectedHosts].some((host) => !actualHosts.has(host))) {
  fail('rendered PUBLIC_HOST set does not exactly match fleet inventory');
}
if (new Set(renderedIds).size !== config.slots.length) fail('rendered deployment names are not unique');
if (new Set(renderedHosts).size !== config.slots.length) fail('rendered PUBLIC_HOST values are not unique');
if (!rendered.includes('PUBLIC_WS_URL') || !rendered.includes('wss://')) fail('rendered fleet is missing WSS endpoints');
if (!rendered.includes('preStop:') || !rendered.includes('/drain')) fail('rendered fleet is missing graceful drain configuration');
if (!rendered.includes('readinessProbe:') || !rendered.includes('livenessProbe:')) fail('rendered fleet is missing health/readiness probes');
if (!rendered.includes('secretKeyRef:') || !rendered.includes('redis-url')) fail('rendered fleet is missing secret-backed Redis configuration');
if (!rendered.includes('podAntiAffinity:')) fail('rendered fleet is missing game-server anti-affinity');

if (checkOnly) {
  console.log('✅ Fleet definition valid: ' + config.slots.length + ' slot(s), ' + seenIds.size + ' unique server IDs, ' + seenHosts.size + ' unique WSS hosts.');
  process.exit(0);
}

if (outputPath) {
  writeFileSync(outputPath, rendered);
  console.log('✅ Rendered ' + config.slots.length + ' game-server slot(s) to ' + outputPath);
} else {
  process.stdout.write(rendered);
}
