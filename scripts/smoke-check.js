import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requiredFiles = [
  'package.json',
  '.env.example',
  'render.yaml',
  'README.md',
  'src/index.js',
  'src/app.js',
  'src/db.js',
  'src/gemini.js',
];

const missing = requiredFiles.filter((file) => !fs.existsSync(path.join(root, file)));
if (missing.length > 0) {
  console.error(`Missing files: ${missing.join(', ')}`);
  process.exit(1);
}

const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
if (!packageJson.scripts?.start || !packageJson.dependencies?.express) {
  console.error('package.json is missing the start script or express dependency');
  process.exit(1);
}

console.log('Smoke check passed: project files and package metadata are present.');
