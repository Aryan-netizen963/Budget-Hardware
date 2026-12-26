// A browser can hold on to an older copy of the page. If this script meets one, fetch the page afresh, once.
if (!document.querySelector('#film')) {
  if (!sessionStorage.getItem('refetched')) { sessionStorage.setItem('refetched', '1'); location.reload(); }
  throw new Error('Older copy of the page: reloading');
}

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ---------- nav ---------- */
const nav = $('#nav'), toggle = $('#navToggle'), drawer = $('#drawer');
const setDrawer = (open) => {
  toggle.setAttribute('aria-expanded', String(open));
  drawer.hidden = !open;
  document.body.classList.toggle('drawer-open', open);
  document.body.style.overflow = open ? 'hidden' : '';
};
toggle.addEventListener('click', () => setDrawer(drawer.hidden));
drawer.addEventListener('click', (e) => { if (e.target.closest('a')) setDrawer(false); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !drawer.hidden) { setDrawer(false); toggle.focus(); } });
$$('a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => {
  const to = a.hash === '#top' ? document.body : $(a.hash);
  if (!to) return;
  e.preventDefault();
  history.pushState(null, '', a.hash);
  // A long glide down the whole page would be slow, so far targets jump.
  const far = Math.abs(to.getBoundingClientRect().top) > innerHeight * 2.5;
  to.scrollIntoView({ behavior: calm || far ? 'auto' : 'smooth' });
  if (a.classList.contains('skip')) { to.tabIndex = -1; to.focus({ preventScroll: true }); }
}));

/* ---------- the film ----------
   The still is its first frame. The video loads after it, fades in once it is
   really playing, and rests while it is off screen. With reduced motion or data
   saving on, or if autoplay is refused, the still stays. */
const hero = $('#hero'), film = $('#film'), behind = $('#behind'), tall = matchMedia('(max-aspect-ratio: 4/5)');
const moving = !calm && !navigator.connection?.saveData;
let seen = true;
const cut = () => {
  const name = `video/day-${tall.matches ? 'tall' : 'wide'}`;
  if (film.dataset.name === name) return;
  film.dataset.name = name;
  film.classList.remove('is-on');
  film.replaceChildren(...[['webm', 'video/webm; codecs="av01.0.08M.08"'], ['mp4', 'video/mp4']].map(([ext, type]) => Object.assign(document.createElement('source'), { src: `${name}.${ext}?v=1`, type })));
  film.load();
};
const roll = () => {
  if (!moving || !seen) { film.pause(); return; }
  cut();
  film.play().catch(() => {});
};
// The film's camera breathes in and out once per loop, by this same curve. The headline moves with it.
const track = (t) => { behind.style.transform = `scale(${1 + 0.0275 * (1 - Math.cos(2 * Math.PI * t / 18))})`; };
if (film.requestVideoFrameCallback) {
  const onFrame = (_, m) => { track(m.mediaTime); film.requestVideoFrameCallback(onFrame); };
  film.requestVideoFrameCallback(onFrame);
} else film.addEventListener('playing', () => { const tick = () => { if (film.paused) return; track(film.currentTime); requestAnimationFrame(tick); }; tick(); });
film.muted = true;
film.addEventListener('playing', () => film.classList.add('is-on'));
tall.addEventListener('change', () => { if (film.dataset.name) { behind.style.transform = ''; cut(); roll(); } });
new IntersectionObserver(([e]) => { seen = e.isIntersecting; roll(); }).observe(hero);
Promise.race([
  Promise.all([$('#filmStill').decode().catch(() => {}), document.fonts.ready]),
  new Promise((r) => setTimeout(r, 1100)),
]).then(() => hero.classList.add('is-up'));

/* ---------- products: a row opens its list, the photo wipes to match ---------- */
const rows = $$('.ri'), view = $('#rangeView'), wide = matchMedia('(min-width: 961px)');
let photo = 0, opened = 0, peek = 0;
const setPhoto = (i) => {
  if (i === photo || !wide.matches) return;
  const down = i > photo, img = new Image();
  photo = i;
  img.alt = '';
  img.src = `images/products/${rows[i].dataset.dept}-1000.webp`;
  img.decode().catch(() => {}).then(() => {
    if (photo !== i) return;
    view.append(img);
    if (!calm) {
      const o = { duration: 850, easing: 'cubic-bezier(.16,1,.3,1)' };
      img.animate([{ clipPath: down ? 'inset(100% 0 0 0)' : 'inset(0 0 100% 0)', transform: 'scale(1.14)' }, { clipPath: 'inset(0)', transform: 'none' }], o)
        .finished.then(() => { while (view.firstChild !== img && view.contains(img)) view.firstChild.remove(); }).catch(() => {});
    } else while (view.firstChild !== img) view.firstChild.remove();
  });
};
$$('[data-shut]').forEach((b) => { b.inert = true; });
const openRow = (i) => {
  opened = opened === i ? -1 : i;
  rows.forEach((r, n) => {
    const on = n === opened;
    r.classList.toggle('is-open', on);
    $('.ri-btn', r).setAttribute('aria-expanded', String(on));
    $('.ri-body', r).inert = !on;
  });
  setPhoto(i);
};
rows.forEach((r, i) => {
  const btn = $('.ri-btn', r);
  btn.addEventListener('click', () => { clearTimeout(peek); openRow(i); });
  btn.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { clearTimeout(peek); r.classList.add('is-peek'); peek = setTimeout(() => setPhoto(i), 90); } });
  btn.addEventListener('pointerleave', () => { r.classList.remove('is-peek'); clearTimeout(peek); });
});
$('#rangeList').addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && opened >= 0) { clearTimeout(peek); setPhoto(opened); } });
new IntersectionObserver(([e], o) => { // fetch the other photos before they are asked for
  if (!e.isIntersecting || !wide.matches) return;
  o.disconnect();
  rows.forEach((r) => { new Image().src = `images/products/${r.dataset.dept}-1000.webp`; });
}, { rootMargin: '400px' }).observe(view);

/* ---------- the main button leans toward the cursor, its label a little more ---------- */
if (!calm && matchMedia('(hover: hover)').matches) $$('[data-magnet]').forEach((b) => {
  const label = b.firstElementChild;
  b.addEventListener('pointermove', (e) => {
    const r = b.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    b.style.transform = `translate(${x * 0.14}px, ${y * 0.22}px)`; label.style.transform = `translate(${x * 0.08}px, ${y * 0.12}px)`;
  });
  b.addEventListener('pointerleave', () => { b.style.transform = label.style.transform = ''; });
  label.style.transition = 'transform .5s cubic-bezier(.16,1,.3,1)';
});

/* ---------- nav and WhatsApp button follow the section on screen ---------- */
const watch = (node, rootMargin, fn) => new IntersectionObserver((es) => fn(es.at(-1).isIntersecting), { rootMargin }).observe(node);
const evening = new Set();
watch(hero, '-24px 0px -92% 0px', (on) => { nav.classList.toggle('is-solid', !on); document.body.classList.toggle('is-night', on); });
// The float steps aside for the hero, and for the store details, which have their own button.
const busy = new Set();
[[hero, '-60% 0px 0px 0px'], [$('.visit-grid'), '-30% 0px 0px 0px']].forEach(([node, m]) => watch(node, m, (on) => { busy[on ? 'add' : 'delete'](node); $('#waFloat').classList.toggle('is-on', !busy.size); }));
['#about', '#visit'].forEach((id) => watch($(id), '-16px 0px -94% 0px', (on) => { evening[on ? 'add' : 'delete'](id); nav.classList.toggle('is-dark', evening.size > 0); }));
$$('.nav-links a').forEach((a) => watch($(a.hash), '-40% 0px -59% 0px', (on) => a.classList.toggle('is-current', on)));
['#sinceScene', '#visitScene'].forEach((id) => new IntersectionObserver(([e], o) => { if (e.isIntersecting) { e.target.classList.add('is-in'); o.disconnect(); } }, { threshold: 0.4 }).observe($(id)));

$$('.marquee-track').forEach((t) => { t.innerHTML += t.innerHTML; });
const reveal = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-in'); reveal.unobserve(e.target); } }), { rootMargin: '0px 0px -10% 0px' });
$$('.reveal').forEach((n) => reveal.observe(n));

/* ---------- open or closed, on Maseru time ---------- */
const DAY = 864e5, OPEN = 8 * 60, CLOSE = 17 * 60;
const easter = (y) => {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return Date.UTC(y, Math.floor(n / 31) - 1, (n % 31) + 1);
};
// Lesotho's public holidays. A Monday the government declares in place of a
// Sunday holiday can't be worked out ahead: add it to EXTRA as 'YYYY-MM-DD'.
const EXTRA = {};
const FIXED = {
  '01-01': "New Year's Day", '03-11': "Moshoeshoe's Day", '05-01': "Workers' Day", '05-25': 'Africa Day',
  '07-17': "King's Birthday", '10-04': 'Independence Day', '12-25': 'Christmas Day', '12-26': 'Boxing Day',
};
const holiday = (day) => {
  const iso = new Date(day).toISOString(), e = easter(+iso.slice(0, 4));
  return EXTRA[iso.slice(0, 10)] || FIXED[iso.slice(5, 10)] ||
    { [e - 2 * DAY]: 'Good Friday', [e + DAY]: 'Easter Monday', [e + 39 * DAY]: 'Ascension Day' }[day];
};
const trades = (day) => new Date(day).getUTCDay() !== 0 && !holiday(day);
const statusText = (now) => {
  const local = now + 2 * 36e5; // Lesotho is UTC+2 all year
  const today = Math.floor(local / DAY) * DAY, mins = (local - today) / 6e4;
  if (trades(today) && mins >= OPEN && mins < CLOSE) return 'Open now, until 17:00';
  if (trades(today) && mins < OPEN) return 'Closed now, opens today at 08:00';
  let next = today + DAY;
  while (!trades(next)) next += DAY;
  const when = next === today + DAY ? 'tomorrow' : new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(next);
  return `Closed ${holiday(today) ? `today for ${holiday(today)}` : 'now'}, opens ${when} at 08:00`;
};
const status = $('#openStatus');
const tell = () => {
  const text = statusText(Date.now());
  status.lastElementChild.textContent = text;
  status.classList.toggle('is-open', text.startsWith('Open'));
};
tell();
setInterval(tell, 6e4);
