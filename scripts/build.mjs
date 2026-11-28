import { cp, mkdir, rm } from 'node:fs/promises';
const root = new URL('../', import.meta.url);
await rm(new URL('dist', root), { recursive: true, force: true });
await mkdir(new URL('dist', root));
for (const file of ['index.html', 'src']) await cp(new URL(file, root), new URL(`dist/${file}`, root), { recursive: true });
console.log('Static app built in dist/ (relative asset and Worker URLs).');
