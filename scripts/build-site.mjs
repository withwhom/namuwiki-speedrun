// 웹사이트를 dist/에 만든다: site/ + 확장과 함께 쓰는 lib·data·icons + 설치용 zip
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const { version } = JSON.parse(readFileSync(join(root, 'extension/manifest.json')));

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
cpSync(join(root, 'site'), dist, { recursive: true });
for (const dir of ['lib', 'data', 'icons']) cpSync(join(root, 'extension', dir), join(dist, dir), { recursive: true });

const page = join(dist, 'index.html');
writeFileSync(page, readFileSync(page, 'utf8').replaceAll('{{VERSION}}', version));

// 압축을 풀면 namuwiki-speedrun 폴더 하나가 나오게 한다.
const tmp = mkdtempSync(join(tmpdir(), 'namu-'));
cpSync(join(root, 'extension'), join(tmp, 'namuwiki-speedrun'), { recursive: true });
execFileSync('zip', ['-qrX', join(dist, 'namuwiki-speedrun.zip'), 'namuwiki-speedrun', '-x', '*.DS_Store'], { cwd: tmp });
rmSync(tmp, { recursive: true, force: true });
console.log(`dist/ 완성 (버전 ${version})`);
