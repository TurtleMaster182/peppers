// Sponsor bar: duplicates the list for a seamless loop and shows a preview card
// (name, tier, one line of info) on hover, keyboard focus, or the first tap.
export function initPartners() {
  const marquee = document.querySelector('[data-marquee]');
  if (!marquee) return;
  const track = marquee.querySelector('.marquee-track');
  const originals = [...track.children];
  if (!originals.length) return;
  for (const chip of track.querySelectorAll('[data-sponsor-width]')) {
    chip.style.setProperty('--sponsor-width', `${chip.dataset.sponsorWidth}px`);
  }
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let copyCount = 0;

  function updateLoop() {
    if (motion.matches) {
      while (copyCount) removeCopy();
      marquee.classList.remove('is-running');
      return;
    }
    const first = originals[0].getBoundingClientRect();
    const last = originals.at(-1).getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(track).columnGap);
    const distance = last.right - first.left + gap;
    const needed = Math.max(1, Math.ceil((marquee.clientWidth + gap) / distance));
    while (copyCount > needed) removeCopy();
    while (copyCount < needed) {
      track.append(...originals.map(item => {
        const copy = item.cloneNode(true);
        copy.setAttribute('aria-hidden', 'true');
        copy.querySelectorAll('a').forEach(link => link.setAttribute('tabindex', '-1'));
        return copy;
      }));
      copyCount++;
    }
    track.style.setProperty('--marquee-distance', `${-distance}px`);
    track.style.setProperty('--marquee-duration', `${distance / 45}s`);
    if (!marquee.classList.contains('is-running')) marquee.scrollLeft = 0;
    marquee.classList.add('is-running');
  }
  function removeCopy() {
    for (let i = 0; i < originals.length; i++) track.lastElementChild.remove();
    copyCount--;
  }
  updateLoop();
  motion.addEventListener('change', updateLoop);
  const sizes = new ResizeObserver(updateLoop);
  sizes.observe(marquee);
  originals.forEach(item => sizes.observe(item));

  const card = document.createElement('div');
  card.className = 'sponsor-card';
  card.setAttribute('aria-hidden', 'true');
  const tier = Object.assign(document.createElement('p'), { className: 'eyebrow' });
  const name = document.createElement('strong');
  const info = document.createElement('p');
  card.append(tier, name, info);
  document.body.append(card);
  let current;

  function show(chip) {
    if (!chip) return;
    current = chip;
    tier.textContent = chip.dataset.sponsorTier || 'Partner';
    const label = chip.querySelector('.sponsor-name') || chip.querySelector('.sponsor-logo');
    name.textContent = label?.textContent.trim() || chip.querySelector('img')?.alt || '';
    info.textContent = chip.querySelector('.sponsor-info')?.textContent || '';
    const box = chip.getBoundingClientRect();
    const width = card.offsetWidth, height = card.offsetHeight;
    const left = Math.min(window.innerWidth - width - 16, Math.max(16, box.left + box.width / 2 - width / 2));
    const above = box.top - height - 12;
    card.style.left = `${left}px`;
    const below = box.bottom + 12;
    const top = above >= 16 && (above > 70 || below + height > window.innerHeight - 16)
      ? above : Math.max(16, Math.min(below, window.innerHeight - height - 16));
    card.style.top = `${top}px`;
    card.classList.add('is-visible');
  }
  function hide() {
    current = undefined;
    card.classList.remove('is-visible');
  }

  track.addEventListener('pointerover', event => {
    const chip = event.target.closest('.sponsor-chip');
    if (chip && chip !== current && event.pointerType === 'mouse') show(chip);
  });
  track.addEventListener('pointerleave', hide);
  track.addEventListener('focusin', event => show(event.target.closest('.sponsor-chip')));
  track.addEventListener('focusout', hide);
  // Touch: the first tap previews, a second tap on the same chip follows the link.
  track.addEventListener('click', event => {
    const chip = event.target.closest('.sponsor-chip');
    if (!chip || event.pointerType === 'mouse' || !event.pointerType) return;
    if (current !== chip) { event.preventDefault(); show(chip); }
  });
  window.addEventListener('scroll', hide, { passive: true });
}
