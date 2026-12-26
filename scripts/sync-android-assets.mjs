import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const pub = path.join(root, 'public');
const dst = path.join(root, 'android', 'app', 'src', 'main', 'assets', 'web');

fs.mkdirSync(dst, { recursive: true });
fs.copyFileSync(path.join(pub, 'styles.css'), path.join(dst, 'styles.css'));
fs.copyFileSync(path.join(pub, 'app.js'), path.join(dst, 'app.js'));

const html = fs
  .readFileSync(path.join(pub, 'index.html'), 'utf8')
  .replace('href="/styles.css"', 'href="./styles.css"')
  .replace('<script type="module" src="/app.js"></script>', '<script src="./app.js"></script>')
  .replace('<link rel="manifest" href="/manifest.json">', '')
  .replace('<link rel="icon" href="/icon.svg" type="image/svg+xml">', '');

fs.writeFileSync(path.join(dst, 'index.html'), html, 'utf8');
console.log('Synced public/ -> android/app/src/main/assets/web/ cleanly as UTF-8 (no BOM).');
