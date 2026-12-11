// Shared motion helpers. dylo_motion.css does press/hover/scroll; this adds panels, swipe-to-close and view changes.
// DM.open(panel) / DM.close(panel) / DM.toggle(panel); a panel with data-swipe="left|right|down" closes on a swipe that way.
// DM.view(() => switchTab()) animates any DOM change with a cross-fade where the browser supports it.
(() => {
  const scrimFor = p => {
    if (!p.dataset.scrim) return null;
    let s = document.querySelector('.m-scrim');
    if (!s) { s = document.createElement('div'); s.className = 'm-scrim'; document.body.appendChild(s); s.addEventListener('click', () => document.querySelectorAll('.m-panel.open[data-scrim]').forEach(close)); }
    return s;
  };
  const open = p => { p.classList.add('open'); scrimFor(p)?.classList.add('open'); };
  const close = p => {
    p.classList.remove('open'); p.style.transform = '';
    if (!document.querySelector('.m-panel.open[data-scrim]')) scrimFor(p)?.classList.remove('open');
  };
  const toggle = p => (p.classList.contains('open') ? close : open)(p);
  const view = fn => (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) ? skipOk(document.startViewTransition(fn)) : fn();
  function skipOk(t) { t.ready.catch(e => { if (e.name !== 'AbortError') throw e; }); return t; }
  for (const ev of ['pageswap', 'pagereveal']) addEventListener(ev, e => { if (e.viewTransition) skipOk(e.viewTransition); });
  // paint saved state at load with no animation
  const still = () => { document.documentElement.classList.add('m-noanim'); requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('m-noanim'))); };

  // swipe a panel out the way it came in (DYLO Video sheets): it follows the finger from where the drag
  // starts, the scrim lifts with it, a flick or 30% travel closes it at the finger's speed, else it springs back
  let drag = null;
  const scrim = () => document.querySelector('.m-scrim');
  addEventListener('pointerdown', e => {
    const p = e.target.closest('.m-panel.open[data-swipe]');
    if (!p || e.target.closest('input,textarea,select,[data-noswipe]')) return;
    drag = { p, dir: p.dataset.swipe, x: e.clientX, y: e.clientY, d: 0, v: 0, at: e.timeStamp, on: false, top: p.scrollTop <= 0 };
  }, { passive: true });
  addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y, down = drag.dir === 'down';
    if (!drag.on) {
      if (Math.hypot(dx, dy) < 6) return;
      const along = down ? dy : drag.dir === 'left' ? -dx : dx, across = down ? dx : dy;
      // a scrolled sheet scrolls instead of dragging; a sideways move is not a swipe
      if (along <= Math.abs(across) || (down && !drag.top)) { drag = null; return; }
      drag.on = true; drag.x = e.clientX; drag.y = e.clientY; drag.at = e.timeStamp;
      drag.p.style.transition = 'none'; drag.p.style.willChange = 'transform';
    }
    const raw = down ? e.clientY - drag.y : drag.dir === 'left' ? drag.x - e.clientX : e.clientX - drag.x;
    const d = Math.max(0, raw), dt = Math.max(1, e.timeStamp - drag.at);
    drag.v = drag.v * .6 + ((d - drag.d) / dt) * .4; drag.d = d; drag.at = e.timeStamp;
    drag.p.style.transform = down ? `translateY(${d}px)` : `translateX(${drag.dir === 'left' ? -d : d}px)`;
    const h = down ? drag.p.offsetHeight : drag.p.offsetWidth, s = scrim();
    if (s && drag.p.dataset.scrim) { s.style.transition = 'none'; s.style.opacity = String(1 - Math.min(1, d / h)); }
  }, { passive: true });
  const end = () => {
    if (!drag) return;
    const { p, d, v, dir, on } = drag; drag = null;
    if (!on) return;
    const h = dir === 'down' ? p.offsetHeight : p.offsetWidth, s = scrim();
    const clear = () => { p.style.transition = p.style.transform = p.style.willChange = ''; if (s) s.style.transition = s.style.opacity = ''; };
    if (d > h * .3 || (v > .4 && d > 24)) {
      const ms = Math.round(Math.min(280, Math.max(140, (h - d) / Math.max(v, 1.6))));
      p.style.transition = `transform ${ms}ms cubic-bezier(.25,.6,.4,1)`;
      p.style.transform = dir === 'down' ? 'translateY(100%)' : `translateX(${dir === 'left' ? '-' : ''}100%)`;
      if (s && p.dataset.scrim) { s.style.transition = `opacity ${ms}ms linear`; s.style.opacity = '0'; }
      setTimeout(() => { p.classList.add('m-noanim'); close(p); clear(); requestAnimationFrame(() => p.classList.remove('m-noanim')); }, ms + 20);
    } else {
      p.style.transition = 'transform .32s cubic-bezier(.2,.9,.3,1.08)'; p.style.transform = '';
      if (s) { s.style.transition = 'opacity .32s'; s.style.opacity = ''; }
      setTimeout(() => { if (!drag) clear(); }, 340);
    }
  };
  addEventListener('pointerup', end); addEventListener('pointercancel', end);

  window.DM = { open, close, toggle, view, still };
})();
