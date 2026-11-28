import { readFile } from 'node:fs/promises';
import { simulatorVersion } from './agent-evidence.mjs';

export const assets = new Map([
  ['index.html', 'text/html'],
  ['styles.css', 'text/css'],
  ['app.js', 'text/javascript'],
  ['scene.js', 'text/javascript'],
  ['cases.js', 'text/javascript'],
  ['cloud.js', 'text/javascript'],
  ['phantom.webp', 'image/webp'],
]);

export function readAsset(name) {
  return readFile(new URL('./dist/' + name, import.meta.url));
}

export async function loadSimulatorFiles() {
  const entries = await Promise.all([...assets].map(async ([name, media_type]) => ({
    name, media_type, bytes: await readAsset(name),
  })));
  if (entries.reduce((total, file) => total + file.bytes.length, 0) > 7_000_000) {
    throw new Error('The simulator files exceed the Workstation attachment limit.');
  }
  const html = entries.find((file) => file.name === 'index.html').bytes.toString('utf8');
  if (!html.includes('<meta name="cortex-relay-demo" content="' + simulatorVersion + '">')) {
    throw new Error('The simulator HTML does not match the Workstation launcher.');
  }
  return entries.map(({ name, media_type, bytes }) => ({ name, media_type, type: 'base64', source: bytes.toString('base64') }));
}
