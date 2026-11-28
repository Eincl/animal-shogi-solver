import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { access, appendFile, cp, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('each deployment serves the stylesheet and complete worker graph from one content version', async t => {
  const root = await mkdtemp(join(tmpdir(), 'animal shogi build #'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'scripts'));
  await Promise.all([
    cp(new URL('../scripts/build.mjs', import.meta.url), join(root, 'scripts/build.mjs')),
    cp(new URL('../index.html', import.meta.url), join(root, 'index.html')),
    cp(new URL('../src/', import.meta.url), join(root, 'src'), { recursive: true }),
  ]);
  async function build() {
    execFileSync(process.execPath, [join(root, 'scripts/build.mjs')], { cwd: root });
    return readFile(join(root, 'dist', 'index.html'), 'utf8');
  }
  const html = await build();
  const css = html.match(/href="\.\/assets\/([a-f0-9]{16})\/style\.css"/)?.[1];
  assert.ok(css);
  assert.match(html, new RegExp(`src="\\./assets/${css}/app\\.js"`));
  const assets = join(root, 'dist', 'assets', css);
  await Promise.all(['engine.js', 'worker.js', 'search.js'].map(file => access(join(assets, file))));
  await appendFile(join(root, 'src', 'engine.js'), '\n// Updated engine dependency.\n');
  assert.ok(!(await build()).includes(`./assets/${css}/`));
});
