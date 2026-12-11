// Unreal-style viewport navigation for any three.js canvas (2026-11-20).
//   RMB drag: look      RMB + W/A/S/D/Q/E: fly (Shift faster, wheel while RMB: fly speed)
//   LMB drag: yaw + move forward/back     MMB drag / LMB+RMB drag: pan
//   Wheel: dolly       Alt+LMB: orbit pivot   Alt+RMB: dolly   Alt+MMB: pan
//   F: focus the frame box    No pointer lock (WebView2 shows an Esc overlay with it).
// Use: const vp = DyloViewport.attach(canvas, camera, { focusBox: () => THREE.Box3, onChange, orbit });
//      orbit: true makes plain LMB drag orbit the pivot (asset-preview style, like UE's mesh and anim editors).
//      call vp.update(dtSeconds) each frame.
// DyloViewport.spacePlay(toggleFn): Space toggles playback anywhere in the app unless typing.
(function () {
  const typing = el => el && (el.tagName === "TEXTAREA" || el.isContentEditable || (el.tagName === "INPUT" &&
    /^(text|search|number|email|password|tel|url)$/i.test(el.type || "text")));

  function attach(canvas, cam, opts) {
    opts = opts || {};
    const V3 = THREE.Vector3;
    const st = { yaw: 0, pitch: 0, pivot: new V3(), speed: 1, keys: new Set(), shift: false,
      btn: 0, alt: false, px: 0, py: 0, scale: 100 };
    const fwd = new V3(), rgt = new V3(), up = new V3(0, 1, 0), tmp = new V3();
    const changed = () => { if (opts.onChange) opts.onChange(); };
    const fromCam = () => {
      cam.getWorldDirection(fwd);
      st.yaw = Math.atan2(fwd.x, fwd.z);
      st.pitch = Math.asin(Math.max(-1, Math.min(1, fwd.y)));
    };
    const apply = () => {
      st.pitch = Math.max(-1.55, Math.min(1.55, st.pitch));
      fwd.set(Math.sin(st.yaw) * Math.cos(st.pitch), Math.sin(st.pitch), Math.cos(st.yaw) * Math.cos(st.pitch));
      cam.lookAt(tmp.copy(cam.position).add(fwd));
      changed();
    };
    const basis = () => { cam.getWorldDirection(fwd); rgt.crossVectors(fwd, up).normalize(); };

    canvas.tabIndex = canvas.tabIndex >= 0 ? canvas.tabIndex : 0;
    canvas.addEventListener("contextmenu", e => e.preventDefault());
    canvas.addEventListener("mousedown", e => {
      st.btn |= (1 << e.button); st.alt = e.altKey; st.px = e.clientX; st.py = e.clientY;
      if (e.button === 1) e.preventDefault();
      canvas.focus({ preventScroll: true });
    });
    addEventListener("mouseup", e => { st.btn &= ~(1 << e.button); if (!(st.btn & 4)) st.keys.clear(); });
    addEventListener("blur", () => { st.btn = 0; st.keys.clear(); st.shift = false; });
    addEventListener("mousemove", e => {
      if (!st.btn) return;
      if ((e.buttons & 7) === 0) { st.btn = 0; return; }
      const dx = e.clientX - st.px, dy = e.clientY - st.py;
      st.px = e.clientX; st.py = e.clientY;
      const k = st.scale * 0.002;
      basis();
      const L = st.btn & 1, M = st.btn & 2, R = st.btn & 4;
      if ((st.alt || opts.orbit) && L && !R) {
        const off = tmp.subVectors(cam.position, st.pivot);
        const r = off.length() || 1;
        const yaw = Math.atan2(off.x, off.z) - dx * 0.006;
        const pit = Math.max(-1.55, Math.min(1.55, Math.asin(Math.max(-1, Math.min(1, off.y / r))) + dy * 0.006));
        cam.position.set(st.pivot.x + r * Math.cos(pit) * Math.sin(yaw), st.pivot.y + r * Math.sin(pit),
          st.pivot.z + r * Math.cos(pit) * Math.cos(yaw));
        cam.lookAt(st.pivot); fromCam(); changed();
      } else if (st.alt && R) {
        cam.position.addScaledVector(fwd, -dy * k * 2); changed();
      } else if (M || (L && R)) {
        cam.position.addScaledVector(rgt, -dx * k).addScaledVector(up, dy * k);
        st.pivot.addScaledVector(rgt, -dx * k).addScaledVector(up, dy * k); changed();
      } else if (R) {
        st.yaw -= dx * 0.004; st.pitch -= dy * 0.004; apply();
      } else if (L) {
        st.yaw -= dx * 0.004;
        cam.position.addScaledVector(tmp.set(Math.sin(st.yaw), 0, Math.cos(st.yaw)), -dy * k * 2); apply();
      }
    });
    canvas.addEventListener("wheel", e => {
      e.preventDefault();
      if (st.btn & 4) { st.speed = Math.max(0.1, Math.min(8, st.speed * (e.deltaY < 0 ? 1.25 : 0.8))); return; }
      basis();
      cam.position.addScaledVector(fwd, -Math.sign(e.deltaY) * st.scale * 0.1); changed();
    }, { passive: false });
    addEventListener("keydown", e => {
      if (typing(document.activeElement)) return;
      const k = e.key.toLowerCase();
      if (k === "shift") st.shift = true;
      if ((st.btn & 4) && k.length === 1 && "wasdqe".includes(k)) { st.keys.add(k); e.preventDefault(); }
      else if (k === "f" && !e.ctrlKey && !e.altKey && !e.metaKey && canvas.matches(":hover")) { focus(); e.preventDefault(); }
    });
    addEventListener("keyup", e => { const k = e.key.toLowerCase(); if (k === "shift") st.shift = false; st.keys.delete(k); });

    function focus(box) {
      box = box || (opts.focusBox && opts.focusBox());
      if (!box || box.isEmpty()) return;
      const c = box.getCenter(new V3()), size = box.getSize(new V3()).length() || 1;
      st.scale = size; st.pivot.copy(c);
      basis();
      // a pane taller than wide sees less sideways than up and down: back off by 1/aspect so the box fits its width too
      cam.position.copy(c).addScaledVector(fwd, -size * 1.3 * Math.max(1, 1 / (cam.aspect || 1)));
      cam.lookAt(c); fromCam(); changed();
    }
    function update(dt) {
      if (!(st.btn & 4) || !st.keys.size) return;
      basis();
      const v = st.scale * 0.6 * st.speed * (st.shift ? 3 : 1) * Math.min(dt, 0.1);
      if (st.keys.has("w")) cam.position.addScaledVector(fwd, v);
      if (st.keys.has("s")) cam.position.addScaledVector(fwd, -v);
      if (st.keys.has("d")) cam.position.addScaledVector(rgt, v);
      if (st.keys.has("a")) cam.position.addScaledVector(rgt, -v);
      if (st.keys.has("e")) cam.position.addScaledVector(up, v);
      if (st.keys.has("q")) cam.position.addScaledVector(up, -v);
      changed();
    }
    fromCam();
    return { focus, update, state: st };
  }

  function spacePlay(toggle) {
    addEventListener("keydown", e => {
      if (e.code !== "Space" || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      const a = document.activeElement;
      if (typing(a) || (a && a.tagName === "SELECT")) return;
      e.preventDefault();
      if (a && a !== document.body && a.blur) a.blur();
      toggle();
    }, true);
  }
  window.DyloViewport = { attach, spacePlay };
})();
