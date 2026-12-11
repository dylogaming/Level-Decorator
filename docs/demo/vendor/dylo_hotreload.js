// Dev hot reload for any DYLO web UI. Active only on localhost, LAN or ?dev=1, so store and public builds never poll.
// CSS changes swap in place (no state lost); HTML or JS changes reload the page.
// <script src="dylo_hotreload.js" defer></script>
(() => {
  const h = location.hostname;
  const dev = /^(localhost|127\.|192\.168\.|10\.|100\.)/.test(h) || location.protocol === "file:" || new URLSearchParams(location.search).has("dev");
  if (!dev) return;
  const seen = new Map();
  // a file saved after this page loaded counts as changed on first sight too, so an edit landing in the
  // gap between load and the first poll is never taken as the baseline (stale CSS, DYLO Chat 2026-11-23)
  const t0 = Math.floor(performance.timeOrigin / 1000) * 1000;
  // servers that send no Cache-Control (pywebview's) let the HTTP cache hand a reload an old file:
  // on first sight compare the cached copy (what this page used) with the server's, and fetch with
  // cache "reload" so the cache always holds the newest copy for the next page load
  const cached = u => fetch(u, { cache: "force-cache" }).then(r => r.ok ? r.text() : null, () => null);
  const get = async u => {
    const old = seen.has(u) ? null : await cached(u);
    const r = await fetch(u, { cache: "reload" });
    if (!r.ok) return null;
    const lm = Date.parse(r.headers.get("last-modified") || ""), t = await r.text();
    return { t, late: lm >= t0 || (old != null && old !== t) };
  };
  const changed = (k, f) => seen.has(k) ? seen.get(k) !== f.t : f.late;
  const tick = async () => {
    const urls = [location.href.split("#")[0], ...[...document.scripts].filter(s => s.src && !s.hasAttribute("data-hr-skip") && new URL(s.src).origin === location.origin).map(s => s.src)];
    const css = [...document.querySelectorAll('link[rel=stylesheet]')].filter(l => new URL(l.href).origin === location.origin);
    for (const u of urls) {
      const f = await get(u);
      if (f == null) continue;
      if (changed(u, f)) return location.reload();
      seen.set(u, f.t);
    }
    for (const l of css) {
      const base = l.href.split("?")[0], f = await get(base);
      if (f == null) continue;
      if (changed(base, f)) l.href = base + "?hr=" + Date.now();
      seen.set(base, f.t);
    }
  };
  setInterval(() => tick().catch(e => console.warn("hotreload", e)), 1000);
})();
