import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const manifests = ['package.json'];

for (const group of ['apps', 'packages']) {
  for (const entry of readdirSync(new URL(`${group}/`, root), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const path = `${group}/${entry.name}/package.json`;
    const files = readdirSync(new URL(`${group}/${entry.name}/`, root));
    if (files.includes('package.json')) manifests.push(path);
  }
}

const rows = [];
for (const path of manifests.sort()) {
  const manifest = JSON.parse(readFileSync(new URL(path, root), 'utf8'));
  const scripts = Object.entries(manifest.scripts ?? {});
  if (scripts.length === 0) {
    rows.push({ Module: path, Script: '(aucun)', Commande: '' });
  } else {
    for (const [name, command] of scripts) {
      rows.push({ Module: path, Script: name, Commande: command });
    }
  }
}

console.table(rows);
