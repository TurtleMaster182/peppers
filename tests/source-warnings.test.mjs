import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { renderPage } from '../scripts/build.mjs';

test('generated HTML points editors to the template and each included module', async () => {
  const template = await readFile(new URL('../src/index.html', import.meta.url), 'utf8');
  const html = await renderPage();
  const warning = 'DO NOT MODIFY HERE, MODIFY AT :';
  assert.ok(html.includes(warning + 'src/index.html'));

  for (const [, path] of template.matchAll(/<!-- include: (\S+) -->/g)) {
    const fragment = await readFile(new URL('../public/' + path, import.meta.url), 'utf8');
    const firstLine = fragment.split(/\r?\n/)[0].trim();
    const start = html.indexOf(warning + 'public/' + path);
    assert.ok(start >= 0, `Missing source warning for ${path}`);
    const afterComment = html.slice(html.indexOf('-->', start) + 3).trimStart();
    assert.ok(afterComment.startsWith(firstLine), `Misplaced source warning for ${path}`);
  }
});
