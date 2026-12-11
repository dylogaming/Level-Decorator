// Web demo: the real Level Decorator panel talks to the page's engine (window.parent.LDDemo) instead of the editor.
// Loaded first in the panel's <head>, before the panel's own scripts.
(function () {
  "use strict";
  const E = window.parent && window.parent.LDDemo;
  if (!E) throw new Error("Level Decorator demo engine missing");
  const isApi = u => /^\/api\//.test(String(u));  // the panel always asks for "/api/..."
  const realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    const url = typeof input === "string" ? input : input.url;
    if (!isApi(url)) return realFetch(input, init);
    const method = ((init && init.method) || "GET").toUpperCase();
    let body;
    try { body = init && init.body ? JSON.parse(init.body) : undefined; } catch (e) { return Promise.resolve(new Response('{"error":"bad body"}', { status: 400 })); }
    return E.api(method, url, body).then(([code, data]) =>
      new Response(JSON.stringify(data), { status: code, headers: { "Content-Type": "application/json" } }));
  };
  // the panel's one synchronous call (saved layout) is answered here; anything else goes to the real XHR
  const RealX = window.XMLHttpRequest;
  function X() { this._x = new RealX(); this._api = false; this.readyState = 0; this.status = 0; this.responseText = ""; }
  X.prototype.open = function (m, u, a) { if (isApi(u)) { this._api = true; this._u = u; this._m = m; } else this._x.open(m, u, a !== false); };
  X.prototype.setRequestHeader = function (k, v) { if (!this._api) this._x.setRequestHeader(k, v); };
  X.prototype.send = function (b) {
    if (!this._api) { const x = this._x; x.onload = this.onload; x.onerror = this.onerror; x.onreadystatechange = this.onreadystatechange; x.send(b); return; }
    this.status = 200; this.readyState = 4; this.responseText = JSON.stringify({ blob: "" });
    if (this.onreadystatechange) this.onreadystatechange();
    if (this.onload) this.onload();
  };
  window.XMLHttpRequest = X;
  // Ctrl and Alt for the wheel and the flip, from either window
  const keys = e => { E.keys.ctrl = e.ctrlKey || e.metaKey; E.keys.alt = e.altKey; };
  addEventListener("keydown", keys, true);
  addEventListener("keyup", keys, true);
  addEventListener("blur", () => { E.keys.ctrl = E.keys.alt = false; });
  // Ctrl+Z / Ctrl+Y the panel did not use itself step the level, like the editor's own undo
  const typing = el => el && (el.tagName === "TEXTAREA" || el.isContentEditable || el.tagName === "INPUT" && /^(text|search|number)$/i.test(el.type || "text"));
  addEventListener("keydown", e => {
    if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey || typing(e.target)) return;
    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) { e.preventDefault(); E.undo(); }
    else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); E.redo(); }
  });
})();
