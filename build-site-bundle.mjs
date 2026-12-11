#!/usr/bin/env node
// Construit ce que kitrys.com publie sous /claude/ : l'archive du plugin et le catalogue marketplace.json.
// Usage : node build-site-bundle.mjs <dossier-de-sortie> [url-de-base, défaut https://kitrys.com/claude]
import { readFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pluginDir = join(here, 'kitrys');
const out = resolve(process.argv[2] || '');
if (!process.argv[2]) { console.error('Usage : node build-site-bundle.mjs <dossier-de-sortie> [url-de-base]'); process.exit(1); }
const base = (process.argv[3] || 'https://kitrys.com/claude').replace(/\/$/, '');

const manifest = JSON.parse(readFileSync(join(pluginDir, '.claude-plugin', 'plugin.json'), 'utf8'));
const zipName = `kitrys-plugin-${manifest.version}.zip`;
mkdirSync(out, { recursive: true });
const zipPath = join(out, zipName);
rmSync(zipPath, { force: true });
// La racine du plugin est à la racine de l'archive ; pas de tests ni de fichiers cachés du système.
execFileSync('zip', ['-r', '-X', '-q', zipPath, '.', '-x', '*.test.mjs', '-x', '*.DS_Store'], { cwd: pluginDir });
const sha256 = createHash('sha256').update(readFileSync(zipPath)).digest('hex');

const marketplace = {
  name: 'kitrys',
  owner: { name: 'Kitrys' },
  plugins: [{
    name: 'kitrys',
    description: manifest.description,
    version: manifest.version,
    source: { source: 'archive', url: `${base}/${zipName}`, sha256 },
  }],
};
writeFileSync(join(out, 'marketplace.json'), `${JSON.stringify(marketplace, null, 2)}\n`);
console.log(`${zipName} ${sha256}\n${join(out, 'marketplace.json')}`);
