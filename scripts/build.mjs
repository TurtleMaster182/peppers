// Assemble ordinary HTML at build time. Browsers receive the complete page.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, sep } from 'node:path';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));

async function renderEvents(fragment, publicRoot) {
  const { events } = JSON.parse(await readFile(resolve(publicRoot, 'data/events.json'), 'utf8'));
  const months = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
  const categories = new Map();
  const categoryKey = label => label.trim().replace(/\s+/g, ' ').toLowerCase();
  for (const { type } of events) {
    const key = categoryKey(type);
    if (!categories.has(key)) {
      categories.set(key, { id: `category-${categories.size + 1}`, label: type[0].toUpperCase() + type.slice(1) });
    }
  }
  const filters = [...categories.values()].map(({ id, label }) =>
    `<button type="button" data-event-filter="${id}" aria-pressed="false">${escapeHtml(label)}</button>`).join('');
  const rows = [...events].sort((a, b) => a.date.localeCompare(b.date)).map(event => {
    const [year, month, day] = event.date.split('-');
    const { id, label } = categories.get(categoryKey(event.type));
    const title = escapeHtml(event.title).replace(/\r?\n/g, '<br>');
    const notes = event.description.split(/\r?\n[\t ]*\r?\n/).map(text => text.trim()).filter(Boolean)
      .map(text => `<p>${escapeHtml(text).replace(/\r?\n/g, ' ')}</p>`).join('');
    const subject = encodeURIComponent(event.subject || `${event.title.replace(/\s+/g, ' ')} enquiry`);
    const stream = URL.parse(event.stream || '');
    const watch = stream && ['https:', 'http:'].includes(stream.protocol)
      ? `<a class="button button-outline event-stream" href="${escapeHtml(stream.href).replaceAll('"', '&quot;')}" target="_blank" rel="noopener noreferrer">Watch stream <span aria-hidden="true">↗</span></a>`
      : '';
    const flames = event.flames === true ? ' data-event-flames' : '';
    return `<article class="event-card" data-event-kind="${id}"${flames}>
          <div class="event-top"><time datetime="${escapeHtml(event.date)}"><strong>${escapeHtml(day)}</strong><span>${months[Number(month) - 1]}<br>${escapeHtml(year)}</span></time><span class="event-category">${escapeHtml(label)}</span></div>
          <h3>${title}</h3><p class="event-location">${escapeHtml(event.location)}</p><p class="event-time">${escapeHtml(event.time)}</p>
          <details><summary>${escapeHtml(event.summary || 'Event details')} <span aria-hidden="true">+</span></summary>
            <div class="event-more">${notes}<a class="button button-outline" href="mailto:contact@peppers-robotics.ro?subject=${subject}">Ask about this event <span aria-hidden="true">↗</span></a></div>
          </details>${watch}
        </article>`;
  });
  const status = events.length ? `Showing all ${events.length} ${events.length === 1 ? 'event' : 'events'}` : 'No upcoming events listed.';
  const slots = { eventRows: rows.join('\n        '), eventStatus: status, eventFilters: filters };
  return fragment.replace(/\{\{(eventRows|eventStatus|eventFilters)\}\}/g, (_, slot) => slots[slot]);
}

function escapeHtml(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

const sponsorFragment = 'modules/partners/section.html';
const sponsorRows = /^([\t ]*)<!-- sponsor rows -->[\s\S]*?^[\t ]*<!-- end sponsor rows -->/m;

async function renderSponsors(fragment, publicRoot, keepMarkers = false) {
  const { sponsors } = JSON.parse(await readFile(resolve(publicRoot, 'data/sponsors.json'), 'utf8'));
  const attribute = text => escapeHtml(text).replaceAll('"', '&quot;');
  const rows = sponsors.map(({ title, type, description, link, logo, open, width }) => {
    const external = URL.parse(link);
    const href = /^#[\w-]+$/.test(link) ? link
      : external && ['http:', 'https:'].includes(external.protocol) ? external.href : '#sponsors';
    const image = logo && /^[\w./ -]+$/.test(logo) && !logo.startsWith('/') && !logo.split('/').includes('..')
      ? `<img class="sponsor-mark" src="./${attribute(logo)}" alt="">` : '';
    const name = escapeHtml(title).replace(/\r?\n/g, '<br> ');
    const size = Number.isInteger(width) && width >= 140 && width <= 560 ? ` data-sponsor-width="${width}"` : '';
    return `<li><a class="sponsor-chip${open ? ' is-open' : ''}" href="${attribute(href)}" data-sponsor-tier="${attribute(type)}"${size}><span class="sponsor-logo">${image}<span class="sponsor-name">${name}</span></span><span class="sponsor-info">${escapeHtml(description)}</span></a></li>`;
  });
  if (!sponsorRows.test(fragment)) throw new Error('The sponsor bar is missing its sponsor rows markers.');
  return fragment.replace(sponsorRows, (_, indent) => {
    const entries = rows.map(row => indent + row);
    if (keepMarkers) {
      entries.unshift(indent + '<!-- sponsor rows -->');
      entries.push(indent + '<!-- end sponsor rows -->');
    }
    return entries.join('\n');
  });
}

function descriptionParagraph(text, className) {
  return text ? `<p class="${className}">${escapeHtml(text.replace(/\r\n?|\n/g, ' '))}</p>` : '';
}

async function renderShowcase(fragment, publicRoot) {
  const { projects, awards } = JSON.parse(await readFile(resolve(publicRoot, 'data/showcase.json'), 'utf8'));
  const projectRows = projects.map(({ season, title, type, description }) => {
    const year = season ? `<span class="project-year">${escapeHtml(season)}</span>` : '';
    return `<li class="project-card">${year}<span class="project-tag">${escapeHtml(type)}</span><h3>${escapeHtml(title)}</h3>${descriptionParagraph(description, 'preview-only')}</li>`;
  });
  const awardRows = awards.map(({ season, major, title, type, description }) => {
    const classes = [major && 'is-major', !season && 'is-undated'].filter(Boolean).join(' ');
    const year = season ? `<span class="award-year">${escapeHtml(season)}</span>` : '';
    const details = `<h3>${escapeHtml(title)}</h3><p>${escapeHtml(type)}</p>`;
    return `<li${classes ? ` class="${classes}"` : ''}>${year}<div>${details}${descriptionParagraph(description, 'award-more preview-only')}</div></li>`;
  });
  const slots = {
    projectCount: projects.length,
    awardCount: awards.length,
    projectRows: projectRows.join('\n        '),
    awardRows: awardRows.join('\n        '),
  };
  return fragment.replace(/\{\{(projectCount|awardCount|projectRows|awardRows)\}\}/g, (_, slot) => slots[slot]);
}

// styles.css is a list of @imports, which browsers fetch one after another. Give the
// page one <link> per file instead so they download in parallel, in the same order.
async function expandStylesheets(html, publicRoot) {
  const link = /^([\t ]*)<link rel="stylesheet" href="styles\.css">[\t ]*$/m;
  const match = link.exec(html);
  if (!match) return html;
  let entry;
  try { entry = await readFile(resolve(publicRoot, 'styles.css'), 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return html; throw error; }
  const files = [...entry.matchAll(/^@import url\("([\w/.-]+\.css)"\);/gm)].map(([, file]) => file);
  if (!files.length) return html;
  const links = files.map(file => `${match[1]}<link rel="stylesheet" href="${file}">`).join('\n');
  return html.slice(0, match.index) + links + html.slice(match.index + match[0].length);
}

function sourceWarning(path, indent = '') {
  const border = '='.repeat(76);
  return [
    `${indent}<!-- ${border}`,
    `${indent}     DO NOT MODIFY HERE, MODIFY AT :${path}`,
    `${indent}     ${border} -->`,
  ].join('\n');
}

export async function renderPage(root = projectRoot) {
  const publicRoot = resolve(root, 'public');
  const template = await readFile(resolve(root, 'src/index.html'), 'utf8');
  const includes = [...template.matchAll(/^([\t ]*)<!-- include: ([\w/.-]+\.html) -->[\t ]*$/gm)];
  let html = template;
  // Reverse order keeps each replacement's offsets stable.
  for (const match of includes.reverse()) {
    const [, indent, relativePath] = match;
    const path = resolve(publicRoot, relativePath);
    if (!path.startsWith(publicRoot + sep)) throw new Error(`Include is outside public/: ${relativePath}`);
    let fragment = await readFile(path, 'utf8');
    if (fragment.includes('<!-- include:')) throw new Error(`Nested includes are unsupported: ${relativePath}`);
    if (relativePath === 'modules/showcase/section.html') fragment = await renderShowcase(fragment, publicRoot);
    if (relativePath === 'modules/events/section.html') fragment = await renderEvents(fragment, publicRoot);
    if (relativePath === sponsorFragment) fragment = await renderSponsors(fragment, publicRoot);
    const source = `public/${relativePath}`;
    // A module can contain its own header, such as the details dialog.
    const content = fragment.trimEnd().split('\n').map((line, index) => {
      const header = line.match(/^([ \t]*)<header(?:\s|>)/i);
      if (index !== 0 && !header) return indent + line;
      return sourceWarning(source, indent + (header?.[1] ?? '')) + '\n' + indent + line;
    }).join('\n');
    html = html.slice(0, match.index) + content + html.slice(match.index + match[0].length);
  }
  if (html.includes('<!-- include:')) throw new Error('Invalid include in src/index.html; use <!-- include: modules/name/section.html --> on its own line.');
  html = await expandStylesheets(html, publicRoot);
  return html.replace('<!doctype html>', `<!doctype html>\n${sourceWarning('src/index.html')}\n<!-- Generated by npm run build. Edit src/index.html and public/modules/ instead. -->`);
}

export async function buildPage(root = projectRoot) {
  const html = await renderPage(root);
  const publicRoot = resolve(root, 'public');
  // Some previews load the section directly instead of assembling the page.
  const path = resolve(publicRoot, sponsorFragment);
  let fragment;
  try { fragment = await readFile(path, 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (fragment !== undefined) {
    const updated = await renderSponsors(fragment, publicRoot, true);
    if (updated !== fragment) await writeFile(path, updated);
  }
  await writeFile(resolve(publicRoot, 'index.html'), html);
  return html;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildPage();
  console.log('Built public/index.html from the page modules.');
}
