// Page behaviour. The three 3D scenes load as separate modules so the page
// stays usable while Three.js is still on its way.

// Scroll progress at which each sheet begins; story.js times the build to these.
const SHEETS = [0, 0.11, 0.255, 0.42, 0.565, 0.705, 0.845];
const NIGHT_AT = 0.875; // where the studio has gone dark
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp01 = (v) => Math.min(1, Math.max(0, v));

/* ---------- loader ---------- */
const loader = $('#loader');
const barEl = $('#loaderBar');
let loadShown = 0, loadTarget = 8;
const tickLoader = () => {
  loadShown += (loadTarget - loadShown) * 0.12;
  barEl.style.transform = `scaleX(${(loadShown / 100).toFixed(3)})`;
  if (loadTarget >= 100 && loadShown > 99.4) { loader.classList.add('is-done'); return; }
  requestAnimationFrame(tickLoader);
};
requestAnimationFrame(tickLoader);
const setLoad = (v) => { loadTarget = Math.max(loadTarget, v); };
// Never hold the page hostage to a slow CDN.
setTimeout(() => setLoad(100), 9000);

/* ---------- nav ---------- */
const nav = $('#nav');
const toggle = $('#navToggle');
const drawer = $('#drawer');
const setDrawer = (open) => {
  toggle.setAttribute('aria-expanded', String(open));
  drawer.hidden = !open;
  document.body.classList.toggle('drawer-open', open);
  document.body.style.overflow = open ? 'hidden' : '';
};
toggle.addEventListener('click', () => setDrawer(drawer.hidden));
drawer.addEventListener('click', (e) => { if (e.target.closest('a')) setDrawer(false); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !drawer.hidden) { setDrawer(false); toggle.focus(); } });

const navLinks = $$('.nav-links a');
const sections = navLinks.map((a) => $(a.getAttribute('href')));

/* ---------- story ---------- */
const story = $('#build');
const panels = $$('.panel', story);
const stageBar = $('#stageBar');
let storyApi = null;
let isStatic = false;

const storyProgress = () => {
  const r = story.getBoundingClientRect();
  const total = story.offsetHeight - innerHeight;
  return clamp01(-r.top / total);
};

const panelOpacity = (i, p) => {
  if (i === 0) return 1 - clamp01((p - 0.04) / 0.03);
  const a = SHEETS[i], b = SHEETS[i + 1] ?? 2;
  return Math.min(clamp01((p - a - 0.006) / 0.022), 1 - clamp01((p - b + 0.026) / 0.02));
};

const updateStory = () => {
  if (isStatic) return;
  const p = storyProgress();
  storyApi && storyApi.setProgress(p);
  panels.forEach((el, i) => {
    const o = panelOpacity(i, p);
    const on = o > 0.01;
    if (on !== el.classList.contains('is-on')) {
      el.classList.toggle('is-on', on);
      el.inert = !on;
    }
    el.style.opacity = o.toFixed(3);
    el.style.translate = `0 ${((1 - o) * (i === 0 ? -30 : 26)).toFixed(1)}px`;
  });
  stageBar.style.transform = `scaleX(${p.toFixed(4)})`;
  const r = story.getBoundingClientRect();
  document.body.classList.toggle('is-night', p >= NIGHT_AT && r.bottom > innerHeight * 0.5);
};

const gotoSheet = (i) => {
  if (isStatic) { panels[i].scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' }); return; }
  const total = story.offsetHeight - innerHeight;
  const target = story.offsetTop + (i === 0 ? 0 : SHEETS[i] + 0.045) * total;
  scrollTo({ top: target, behavior: reduced ? 'auto' : 'smooth' });
};
$$('[data-goto]').forEach((b) => b.addEventListener('click', () => gotoSheet(+b.dataset.goto)));

const goStatic = () => {
  isStatic = true;
  story.classList.add('is-static');
  panels.forEach((el) => { el.inert = false; el.style.opacity = ''; el.style.translate = ''; });
  setLoad(100);
};

const hasWebGL = !new URLSearchParams(location.search).has('static') && (() => {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
})();

const quality = (() => {
  const small = Math.min(screen.width, screen.height) < 700;
  const weak = (navigator.hardwareConcurrency || 4) <= 4 || small;
  return { high: !weak, dpr: Math.min(devicePixelRatio || 1, weak ? 1.5 : 2), shadow: weak ? 1024 : 2048, bloom: weak ? 0.35 : 0.5, small };
})();

if (hasWebGL) {
  setLoad(30);
  import('./three/story.js')
    .then(async (m) => {
      setLoad(55);
      storyApi = await m.initStory({ canvas: $('#storyCanvas'), labelsEl: $('#labels'), quality, reduced, onStep: setLoad });
      const fmt = (n) => n.toLocaleString('en-ZA').replace(/,/g, ' ');
      $$('[data-stat]').forEach((el) => { const v = storyApi.stats[el.dataset.stat]; if (v != null) el.textContent = fmt(v); });
      updateStory();
      storyApi.start();
      requestAnimationFrame(() => requestAnimationFrame(() => setLoad(100)));
    })
    .catch((err) => { console.error('3D story failed to start', err); goStatic(); });
} else {
  goStatic();
}

/* ---------- scroll ---------- */
const waFloat = $('#waFloat');
let ticking = false;
const onScroll = () => {
  ticking = false;
  updateStory();
  const y = scrollY;
  nav.classList.toggle('is-solid', y > story.offsetTop + story.offsetHeight - innerHeight - 10 || isStatic && y > 40);
  // The nav carries WhatsApp through the story; the bubble takes over after it.
  waFloat.classList.toggle('is-on', isStatic ? y > innerHeight * 0.5 : y > story.offsetTop + story.offsetHeight - innerHeight * 0.6);
  const mid = y + innerHeight * 0.4;
  let cur = -1;
  sections.forEach((s, i) => { if (s && s.offsetTop <= mid && s.offsetTop + s.offsetHeight > mid) cur = i; });
  navLinks.forEach((a, i) => a.classList.toggle('is-current', i === cur));
};
addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
addEventListener('resize', onScroll);
onScroll();

/* ---------- lazy 3D for planner and range ---------- */
const lazy = (el, load) => {
  if (!el || !hasWebGL) return;
  const io = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    io.disconnect();
    load();
  }, { rootMargin: '600px 0px' });
  io.observe(el);
};
lazy($('#plan'), () => import('./three/planner.js').then((m) => m.initPlanner({ quality, reduced })).catch((e) => console.error('Planner failed', e)));
lazy($('#range'), () => import('./three/range.js').then((m) => m.initRange({ quality, reduced })).catch((e) => console.error('Range viewer failed', e)));

// Range list works as a plain list even before (or without) the 3D viewer.
$$('.ri').forEach((b) => b.addEventListener('click', () => {
  $$('.ri').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
  document.dispatchEvent(new CustomEvent('range:select', { detail: b.dataset.obj }));
}));

/* ---------- marquee ---------- */
$$('.marquee-track').forEach((t) => { t.innerHTML += t.innerHTML; });

/* ---------- reveal + counters ---------- */
const reveal = new IntersectionObserver((entries) => {
  entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-in'); reveal.unobserve(e.target); } });
}, { rootMargin: '0px 0px -10% 0px' });
$$('.reveal').forEach((el) => reveal.observe(el));

const counters = new IntersectionObserver((entries) => {
  entries.forEach((e) => {
    if (!e.isIntersecting) return;
    counters.unobserve(e.target);
    const el = e.target, to = +el.dataset.count, suffix = to >= 1000 ? '+' : '';
    const fmt = (n) => n.toLocaleString('en-ZA').replace(/,/g, ' ') + suffix;
    if (reduced) { el.textContent = fmt(to); return; }
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / 1600);
      el.textContent = fmt(Math.round(to * (1 - Math.pow(1 - t, 4))));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}, { threshold: 0.6 });
$$('[data-count]').forEach((el) => counters.observe(el));

/* ---------- open now (Maseru time) ---------- */
const status = $('#openStatus');
const updateOpen = () => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Maseru', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  const mins = +parts.hour * 60 + +parts.minute;
  const sunday = parts.weekday === 'Sun';
  const open = !sunday && mins >= 480 && mins < 1020;
  let text;
  if (open) text = `Open now · closes 17:00`;
  else if (!sunday && mins < 480) text = 'Closed · opens 08:00 today';
  else text = `Closed · opens 08:00 ${parts.weekday === 'Sat' || sunday ? 'Monday' : 'tomorrow'}`;
  status.classList.toggle('is-open', open);
  status.querySelector('span').textContent = text;
};
updateOpen();
setInterval(updateOpen, 60000);

