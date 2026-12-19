import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { renderPage } from '../scripts/build.mjs';

test('flames follow the selected event through date sorting and default to off', async t => {
  const root = await mkdtemp(join(tmpdir(), 'event-flames-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const dir of ['src', 'public/data', 'public/modules/events']) {
    await mkdir(join(root, dir), { recursive: true });
  }
  await writeFile(join(root, 'src/index.html'), '<!-- include: modules/events/section.html -->');
  await writeFile(join(root, 'public/modules/events/section.html'), '{{eventRows}}');
  const event = { type: 'Meet', description: '', time: '', location: '' };
  const events = [
    { ...event, title: 'Featured', date: '2027-01-03', flames: true },
    { ...event, title: 'Legacy', date: '2027-01-01' },
    { ...event, title: 'Disabled', date: '2027-01-02', flames: false },
  ];
  await writeFile(join(root, 'public/data/events.json'), JSON.stringify({ events }));
  const html = await renderPage(root);
  const cards = [...html.matchAll(/<article ([^>]+)>[\s\S]*?<h3>([^<]+)<\/h3>/g)];
  assert.deepEqual(cards.map(([, attrs, title]) => [title, attrs.includes('data-event-flames')]), [
    ['Legacy', false], ['Disabled', false], ['Featured', true],
  ]);
});
