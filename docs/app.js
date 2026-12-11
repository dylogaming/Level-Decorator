// Red-box overlays. Box coords are image pixels, measured from the live panel with each panel.png shot
// (capture/docs_shots.py writes img/boxes.json and img/boxes.js together, so the boxes always match the picture).
if (!window.LD_BOXES) throw new Error("img/boxes.js missing: rerun capture/docs_shots.py panel");
const SIZE = window.LD_BOXES.panel.size;
const BOXES = window.LD_BOXES.panel.boxes;
const FIGS = {
  run: { size: [1000, 448], boxes: { euw: [524, 110, 639, 293], runitem: [640, 148, 985, 171] } },
  panel: ["views", "actor", "asset", "tiles", "pgear", "outliner", "meshes"],
};

const scopeOf = (el) => el.closest(".feat") || el.closest(".sec");

function build(fig) {
  const spec = FIGS[fig.dataset.fig];
  if (!spec) return;
  const size = Array.isArray(spec) ? SIZE : spec.size;
  const boxes = Array.isArray(spec) ? Object.fromEntries(spec.map((id) => [id, BOXES[id]])) : spec.boxes;
  const img = fig.querySelector("img");
  const stage = document.createElement("div");
  stage.className = "stage";
  img.replaceWith(stage);
  stage.appendChild(img);
  const legend = [...scopeOf(fig).querySelectorAll(".legend [data-box]")].map((li) => li.dataset.box);
  for (const [id, [x1, y1, x2, y2]] of Object.entries(boxes)) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "bx";
    b.dataset.id = id;
    b.style.left = (x1 / size[0]) * 100 + "%";
    b.style.top = (y1 / size[1]) * 100 + "%";
    b.style.width = ((x2 - x1) / size[0]) * 100 + "%";
    b.style.height = ((y2 - y1) / size[1]) * 100 + "%";
    const n = legend.indexOf(id);
    if (n >= 0) { const num = document.createElement("span"); num.className = "num"; num.textContent = n + 1; b.appendChild(num); }
    b.setAttribute("aria-label", id);
    stage.appendChild(b);
  }
}

// PROTECTED — Interface hover fade and click-to-focus, confirmed working 2026-10-06 @4b0dc61. Do not modify without explicit ask.
function hot(scope, id, on) {
  scope.classList.toggle("focus", on);
  for (const el of scope.querySelectorAll(`[data-box="${id}"], .bx[data-id="${id}"]`)) el.classList.toggle("hot", on);
}

function flash(el) {
  // list beside the picture: always on screen and already lit by the hover, so no flash
  if (el.closest(".figside .legend")) return;
  el.classList.remove("flash");
  void el.offsetWidth;
  el.classList.add("flash");
}

document.querySelectorAll(".fig[data-fig]").forEach(build);
document.querySelectorAll(".legend [data-box]").forEach((li) => {
  const n = [...li.closest(".legend").querySelectorAll("[data-box]")].indexOf(li) + 1;
  const num = document.createElement("span"), body = document.createElement("span");
  num.className = "num"; num.textContent = n;
  body.append(...li.childNodes);
  li.append(num, body);
});

document.addEventListener("mouseover", (e) => {
  const t = e.target.closest("[data-box], .bx");
  if (!t) return;
  const id = t.dataset.box || t.dataset.id;
  const scope = scopeOf(t);
  hot(scope, id, true);
  t.addEventListener("mouseleave", () => hot(scope, id, false), { once: true });
});

// Scroll only when the partner is off screen (list beside the picture: never)
const inView = (el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; };

document.addEventListener("click", (e) => {
  const bx = e.target.closest(".bx");
  if (bx) {
    const txt = scopeOf(bx).querySelector(`[data-box="${bx.dataset.id}"]`);
    if (txt) { if (!inView(txt)) txt.scrollIntoView({ behavior: "smooth", block: "center" }); flash(txt); }
    return;
  }
  const mk = e.target.closest("[data-box]");
  if (mk) {
    const box = scopeOf(mk).querySelector(`.bx[data-id="${mk.dataset.box}"]`);
    if (box) { if (!inView(box)) box.closest(".fig").scrollIntoView({ behavior: "smooth", block: "center" }); flash(box); }
  }
});

// Attachment tabs swap the figure image; dylo_persist remembers the choice.
function paintAttach() {
  const on = document.querySelector('[data-tabs="attachTab"] .active');
  if (on) document.querySelector('[data-fig="attach"] img').src = on.dataset.src;
}
document.querySelectorAll('[data-tabs="attachTab"] [data-tab]').forEach((b) =>
  b.addEventListener("click", () => {
    if (window.DP) DP.tab("attachTab", b.dataset.tab);
    else { b.parentElement.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("active", x === b)); }
    paintAttach();
  }));
paintAttach();

// Scrollspy for the side nav.
const links = [...document.querySelectorAll(".nav a")];
const targets = links.map((a) => document.querySelector(a.getAttribute("href"))).filter(Boolean);
// A folded section lights its own row while you read inside it; open, the sub-entry lights (2026-12-07).
function spy() {
  let cur = targets[0];
  for (const t of targets) if (t.getBoundingClientRect().top < 120) cur = t;
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) cur = targets[targets.length - 1];
  const picked = location.hash && targets.find((t) => "#" + t.id === location.hash);
  if (picked && Math.abs(picked.getBoundingClientRect().top - 64) < 48) cur = picked;  // the entry just clicked, not the article right under its heading
  let on = links.find((a) => a.getAttribute("href") === "#" + cur.id);
  const fold = on && on.closest("ul[hidden]");
  if (fold) on = fold.parentElement.querySelector(":scope > a");
  links.forEach((a) => a.classList.toggle("active", a === on));
}
addEventListener("scroll", spy, { passive: true });

// Folds: closed by default, chevron click or Left/Right arrow; kept between visits.
const navBox = document.querySelector(".nav");
function setFold(li, open) {
  li.querySelector(":scope > ul").hidden = !open;
  li.querySelector(".nx").setAttribute("aria-expanded", String(open));
  if (window.DP) DP.set("nav-open-" + li.querySelector(":scope > a").getAttribute("href"), open);
  spy();
}
navBox.querySelectorAll(".fold").forEach((li) => {
  if (window.DP && DP.get("nav-open-" + li.querySelector(":scope > a").getAttribute("href"), false)) setFold(li, true);
  li.querySelector(".nx").addEventListener("click", () => setFold(li, li.querySelector(":scope > ul").hidden));
});
spy();
// Arrow keys after a click in the nav: Up/Down go to the next entry, Right opens, Left closes or goes up to the section
dyloTree(navBox, {
  rows: () => links.filter((a) => !a.closest("ul[hidden]")).map((a) => {
    const li = a.parentElement, sub = li.querySelector(":scope > ul");
    return { id: a.getAttribute("href"), depth: a.closest("ul") === navBox ? 0 : 1, open: sub ? !sub.hidden : null, el: a };
  }),
  at: (el) => { const a = el.closest(".nav li") && el.closest(".nav li").querySelector(":scope > a"); return a ? a.getAttribute("href") : null; },
  select: (ids) => { const a = links.find((x) => x.getAttribute("href") === ids[ids.length - 1]); if (a) { a.focus({ preventScroll: true }); a.click(); } },
  toggle: (id) => { const a = links.find((x) => x.getAttribute("href") === id); if (a) setFold(a.parentElement, a.parentElement.querySelector(":scope > ul").hidden); },
});
// Right-click the nav: Expand all / Collapse all.
const navMenu = document.createElement("div");
navMenu.className = "navmenu";
navMenu.hidden = true;
navMenu.setAttribute("role", "menu");
[["Expand all", true], ["Collapse all", false]].forEach(([label, open]) => {
  const b = document.createElement("button");
  b.type = "button";
  b.setAttribute("role", "menuitem");
  b.textContent = label;
  b.addEventListener("click", () => { navBox.querySelectorAll(".fold").forEach((li) => setFold(li, open)); navMenu.hidden = true; });
  navMenu.appendChild(b);
});
document.body.appendChild(navMenu);
navBox.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  navMenu.hidden = false;
  navMenu.style.left = Math.min(e.clientX, innerWidth - navMenu.offsetWidth - 8) + "px";
  navMenu.style.top = Math.min(e.clientY, innerHeight - navMenu.offsetHeight - 8) + "px";
  navMenu.querySelector("button").focus();
});
addEventListener("pointerdown", (e) => { if (!navMenu.contains(e.target)) navMenu.hidden = true; });
addEventListener("keydown", (e) => { if (e.key === "Escape") navMenu.hidden = true; });

const tog = document.querySelector(".side-toggle");
tog.addEventListener("click", () => {
  const open = document.querySelector(".side").classList.toggle("open");
  tog.setAttribute("aria-expanded", open);
});
document.querySelectorAll(".nav a").forEach((a) => a.addEventListener("click", () => document.querySelector(".side").classList.remove("open")));

// Clips load and play only while on screen, and drop their frames when they leave (keeps GPU memory low).
const clipIO = new IntersectionObserver((es) => {
  for (const e of es) {
    const v = e.target;
    if (e.isIntersecting) {
      if (!v.src) v.src = v.dataset.src;
      v.play().catch(() => {});
    } else if (v.src) {
      v.pause();
      v.removeAttribute("src");
      v.load();
    }
  }
}, { rootMargin: "0px" });
document.querySelectorAll("video[data-src]").forEach((v) => clipIO.observe(v));
