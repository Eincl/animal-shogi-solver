import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const source = new URL('src/', root);
const output = new URL('dist/', root);
const files = (await readdir(source, { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile())
  .map(entry => pathToFileURL(join(entry.parentPath, entry.name)))
  .sort((a, b) => a.href.localeCompare(b.href));
const hash = createHash('sha256');
for (const file of files) {
  hash.update(file.href.slice(source.href.length)).update('\0');
  hash.update(await readFile(file)).update('\0');
}
const version = hash.digest('hex').slice(0, 16);
const assets = `assets/${version}/`;
const html = await readFile(new URL('index.html', root), 'utf8');

await rm(output, { recursive: true, force: true });
await mkdir(new URL('assets/', output), { recursive: true });
await cp(source, new URL(assets, output), { recursive: true });
// Keep the old paths usable for visitors carrying an older, unversioned HTML page.
await cp(source, new URL('src/', output), { recursive: true });
await writeFile(new URL('index.html', output), html.replaceAll('./src/', `./${assets}`));
console.log(`Static app built in dist/ with versioned assets at ${assets}`);
