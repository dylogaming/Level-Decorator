// Arrow keys in a tree list, the way Unreal's Content Browser folders work. Starts once a row is clicked.
// Up/Down/Home/End/PageUp/PageDown move the selection, Shift extends it. Right opens a closed row, then goes to its first child.
// Left closes an open row, then goes to its parent.
// dyloTree(box, { rows: () => visible rows top to bottom as [{id, depth, open, el}] (open: true, false, or null without children),
//                 at: element => row id or null, select: ids => {}, toggle: id => {} })
function dyloTree(box, o) {
  let on = false, cur = null, from = null;
  document.addEventListener("pointerdown", e => {
    if (e.target.closest('[role="menu"]')) return;  // a row's own menu keeps the keys on the list
    on = box.contains(e.target);
    const id = on ? o.at(e.target) : null;
    if (id !== null) { cur = id; if (!e.shiftKey) from = id; }
  }, true);
  document.addEventListener("keydown", e => {
    if (!on || e.ctrlKey || e.altKey || e.metaKey || e.target.closest('input, textarea, select, [contenteditable], [role="menu"], [role="dialog"]')) return;
    const L = o.rows(), i = L.findIndex(r => r.id === cur), r = L[i];
    if (!L.length) return;
    const page = r ? Math.max(1, Math.floor(box.clientHeight / (r.el.offsetHeight || 1)) - 1) : 1;
    let j = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: L.length - 1, PageDown: i + page, PageUp: i - page }[e.key];
    const side = e.key === "ArrowLeft" || e.key === "ArrowRight";
    if (j === undefined && !side) return;
    e.preventDefault();
    if (side) {
      if (!r) return;
      if (r.open === (e.key === "ArrowLeft")) { o.toggle(r.id); return; }
      if (e.key === "ArrowRight") { if (!r.open) return; j = i + 1; }
      else { j = i - 1; while (j >= 0 && L[j].depth >= r.depth) j--; if (j < 0) return; }
    }
    j = Math.max(0, Math.min(L.length - 1, j));
    if (j === i && !side) return;
    cur = L[j].id;
    const a = e.shiftKey && !side ? L.findIndex(x => x.id === from) : -1;
    if (a < 0) from = cur;
    L[j].el.scrollIntoView({ block: "nearest" });
    o.select(a < 0 ? [cur] : L.slice(Math.min(a, j), Math.max(a, j) + 1).map(x => x.id));
  });
}
