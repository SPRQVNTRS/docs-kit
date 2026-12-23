import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcAssets = path.join(root, 'src', 'assets');
const distDir = path.join(root, 'dist');

await mkdir(distDir, { recursive: true });
await Promise.all([
  copyFile(path.join(srcAssets, 'contract.css'), path.join(distDir, 'contract.css')),
  copyFile(path.join(srcAssets, 'styles.css'), path.join(distDir, 'styles.css')),
  copyFile(path.join(srcAssets, 'theme-init.js'), path.join(distDir, 'theme-init.js')),
]);
