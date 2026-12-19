# Maintaining the Peppers website

## The usual edit

1. Start the preview with `npm start` and open http://127.0.0.1:4173.
2. Find the section in `public/modules/`. Open its `section.html` to change text, links, or images.
3. Save and refresh. For appearance changes, edit that section's `styles.css`; its phone/tablet rules are in the same file.
4. Run `npm test`, then `npm run build`. Check desktop and phone layouts before publishing.

Never edit `public/index.html` directly: the next build replaces it. The file is kept in the repository as a ready-to-serve snapshot, but the section files are the source of truth.

## Update the featured robot

1. In `public/modules/hero/section.html`, update the featured robot's year, title, cover image, and alt text. The gallery button's `data-season-title`, `data-season-year`, and `data-season-description` supply the popup text.
2. In `public/data/seasons.json`, update the entry matching the button's `data-season-target`. Copy another entry as a starting point if you are featuring a new robot. Keep JSON commas and quotes valid.
3. Add media entries such as `{ "src": "2026-2027/photo.jpeg", "alt": "Description of the robot" }`. Videos also need `"type": "video"`; a `poster` is optional. Short silent loops use `"type": "clip"` (they autoplay like a GIF). An optional `"model": "models/robot.glb"` enables the popup's 3D preview.
4. Update `lib/team-info.mjs` if the bot's approved team facts have changed.

Keep media light, or the page loads slowly:

- **Never add GIFs.** Convert them to a looping clip, which is about 30× smaller: `ffmpeg -i in.gif -movflags +faststart -pix_fmt yuv420p -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2" -c:v libx264 -crf 26 -an out.mp4`, plus a poster with `ffmpeg -i out.mp4 -frames:v 1 out-poster.jpg`.
- **Photos:** at most about 2560 px wide. Update `width`/`height` in the HTML to match.
- **3D models:** shrink exported `.glb` files before adding them: `npx @gltf-transform/cli optimize in.glb out.glb --compress quantize --texture-compress webp --texture-size 1024 --simplify-ratio 0.35 --simplify-error 0.002`. Do not use Draco or Meshopt compression; the viewer has no decoder for them.

Keep real robot files separate from the supplied demo models until their replacements are ready.

## Change events

Check **Special effect** on an event and save to add steady flames at the bottom of that card. Uncheck it to turn them off. The effect uses `"flames": true` in `public/data/events.json`, ignores scroll speed and page position, and respects reduced motion.

Run `python3 scripts/edit-showcase.py --events` to add, edit, or delete upcoming events at `http://127.0.0.1:4175`. The editor saves to `public/data/events.json`. Refresh the website preview after saving. The site orders cards by date and scrolls horizontally when more than three match the current filter. Keep the draft notice until the schedule is confirmed.

## Edit the sponsors bar

Run `python3 scripts/edit-showcase.py --sponsors` from the project folder. The local editor opens at `http://127.0.0.1:4176`. Add, edit, reorder, or delete sponsors and open slots. Set the display name, tier label, destination link, and short description. To display a logo, put the approved image under `public/` and enter its path relative to that folder, such as `photos/sponsor.png` or `sponsors/primaria_iasi.svg`.

The card displays the sponsor name alongside its logo. Press Enter in the name field to set a line break. Set **Clickable card width (pixels)** to size the whole link, or leave it blank for automatic sizing. Use **Show as an open slot** for placeholders with dashed borders.

The editor saves to `public/data/sponsors.json` and rebuilds the homepage and standalone sponsor section. Refresh the preview after saving. Press Ctrl+C in the terminal to stop the editor.

## Support us: monthly link and benefits table

In `public/modules/sponsors/section.html`:

- **Newsletter button** (`data-newsletter`, in `public/modules/contact/section.html`): replace its `href` with the real newsletter sign-up page (Mailchimp, Substack, Buttondown…). Until then it opens an email.
- **Monthly support button** (`data-subscribe`): replace its `href` with the real subscription or donation page (Patreon, Stripe, Revolut, bank page…). Until then it opens an email.
- **Benefits table**: one `<tr>` per benefit, one cell per tier (Mild, Hot, Extra hot, Inferno). Use the existing "Included"/"Not included" cells or plain text. Every row must have one cell per tier; `npm test` checks this. The tiers are a proposal — confirm them with the team and add contribution amounts if you want them public.

## Projects and awards

Run `python3 scripts/edit-showcase.py` from the project folder. The local editor opens at `http://127.0.0.1:4174` with Awards selected. Select an existing entry or add one, then save the prize title, free-text prize type, and optional year and description. The Year field accepts a single year or a season range. To remove an entry, open it, click Delete, and confirm. Refresh the website preview to see the change. Press Ctrl+C in the terminal to stop the editor.

Entries live in `public/data/showcase.json`. The build fills the list and tab counts in `public/modules/showcase/section.html` from those entries. Set an award's `major` field in the data file to give it a star. The Q&A bot gets its achievement list from the same data when the site server starts.

Hovering or clicking a project or award opens a small preview card (like a Wikipedia link preview). The card shows text marked `class="preview-only"`: a project's description, or an award's `p.award-more` season summary. That text is hidden in the list while JavaScript runs and visible without it. Keep it to approved facts. Behavior: `public/js/hover-preview.js` (shared) and `initShowcasePreviews` in `public/modules/showcase/index.js`; styles: `public/css/preview.css`.

## Change gallery photos or the film

Album buttons live in `public/modules/gallery/section.html`. Each `data-open-album` matches a key in `public/data/albums.json`; add, remove, or reorder that entry's `media` array to update its photo stack.

The film's source and poster are set in the `[data-open-film]` handler in `public/modules/details/index.js`. The popup's behavior is shared by albums and seasons. Its layout is in that folder's `styles.css`; photo-stack behavior/styles are in `public/js/photo-deck.js` and `public/css/photo-deck.css`.

## Change colors, navigation, or contact details

- Edit `public/css/theme.css` for colors. The team palette is at the top of `:root`: cyan `#57BEBB`, red `#CE6153`, dark red `#3E3035` (used instead of black) and dark green `#5F7B71` (used instead of greys). `--accent` (red) is for accents and filled areas, `--accent-2` (cyan) for hover and focus, `--button-bg` (dark green) for buttons. Light-theme differences belong in `:root.light-mode` in that same file.
- Edit `public/modules/header/section.html` and `public/modules/footer/section.html` for navigation links. An `href="#events"` must match an element with `id="events"`.
- The email is intentionally visible in several places. Search the project for `contact@peppers-robotics.ro` when changing it, including links' `mailto:` addresses and bot facts. Social links appear in contact and footer modules.
- Site title, description, fonts, and script links live in `src/index.html`. Theme preference is applied by `public/js/theme.js` before the page paints.

## Add or reorder a section

1. Make `public/modules/your-section/section.html` and `styles.css`. Use a unique section `id`; follow an existing section's heading and spacing markup.
2. Add `<!-- include: modules/your-section/section.html -->` on its own line inside `<main>` in `src/index.html`. Move include lines to reorder sections. Include paths are relative to `public/`; nested includes are deliberately unsupported.
3. Add `@import url("modules/your-section/styles.css");` to `public/styles.css` before shared effects. The build turns this list into one `<link>` per file so browsers download them in parallel.
4. If the section needs behavior, export an initializer from its `index.js`, import it in `public/js/main.js`, and call it before the visual effects. Static sections need no JavaScript file.
5. Add navigation links where appropriate. Run the tests and build.

## Visual effects and shared code

Scroll effects:

- **Flames** (`public/js/heat-flames.js`): embers at the top of the page, building slowly while reading, then a full fire once the footer is on screen. Fast scrolling fans them briefly. Change how strong they get in `flameIntensity`, how tall in `ROWS` and `COOLING`, colors in `STOPS`, and how see-through in `.heat-flames` (`opacity`) in `public/css/effects.css`. The footer has extra bottom padding so its text sits above the fire.
- **Progress line and badge** (`public/js/scroll-fx.js`): the red line under the header and the rotating “Bring the heat” badge in Who we are.

All of these stop moving for visitors who prefer reduced motion.

Reveal and liquid-glass effects start at the end of `public/js/main.js` (the gallery photo burn starts from `public/js/photo-deck.js`). Remove the relevant initializer call and import there to disable an effect. All respect the visitor's reduced-motion preference. Their CSS is in `public/css/effects.css`.

Adjust dither cell size with `--dither-pixel-size` in `public/css/effects.css` (default `5`, without a unit). Each square cell is 5 × 5 CSS pixels on screen for both photos and other content, independent of photo resolution and cropping. Override the property on a section or individual reveal target for a different size. The reveal duration is set by `REVEAL_DURATION` in `public/js/dither-reveal.js`.

Every reveal generates a fresh matrix from a random starting cell and a procedural ink-flow formula. There are no reusable animation maps. The solver runs on demand in `public/js/ink-worker.js`, with a cooperative fallback. See [the formula and measured inputs](docs/dither-flow.md). Below-fold photos use `data-viewport-src` and a matching `<noscript>` image so the browser does not request them before their section arrives on screen; keep both URLs and alt text in sync when replacing a photo.

Within each 5 × 5 cell, the reveal grows from a center dot through a plus, a 3 × 3 square, and a rounded square before filling the corners. The exact patterns and stage spacing are in `public/js/dither-pattern.js`; the ink formula determines when each cell starts this sequence.

The ink grows along a newly generated branching tree, then thickens sideways to fill the gaps. Branch density and the contrast between fast channels and slow lateral spreading are set in `public/js/ink-field.js`.

The shared 3D viewer is in `public/js/viewer.js` and `public/css/viewer.css`. Keep its pinned library URLs and integrity values together; security headers must permit those exact URLs. Routine content edits do not need changes to the viewer or API.

## Before handing the site to the next team

- Confirm that `npm test` and `npm run build` pass.
- Open the preview on a desktop and a narrow phone window. Check the mobile menu, dark/light theme, event filters, FAQ links, each gallery, 3D controls, film playback, and contact links.
- Check the chat with configured server settings; never commit a real API key. This refactor's automated tests mock upstream chat requests.
- Confirm event information and sponsor copy. Update copyright and season years where needed.
- Give the next maintainer access to the repository and hosting account through the services' normal invitation process. Explain where server environment settings are managed without putting secrets in this document.
- Point them to this guide and the section table in `README.md`.

## Troubleshooting

**My edit disappears:** you edited generated `public/index.html`. Make the edit in the matching module or `src/index.html`.

**An edit does not appear:** save the file and refresh. A plain static server needs `npm run build` after HTML edits; this project's `npm start` assembles them on refresh. Restart after changing server scripts or environment settings.

**The build fails:** check the include path named in the error. Every include must be on its own line and point to an existing `.html` file under `public/`.

**A link/image/gallery stops working:** check the path and case, then run `npm test`. Browser paths omit the `public/` prefix. JSON gallery IDs must match the HTML's data attributes.

**Port 4173 is busy:** stop the existing preview, or run with a different `PORT` setting. The server prints the address to open.
