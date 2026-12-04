/**
 * 잔 진열대: a low board holding four glasses, soju, beer, makgeolli, wine.
 * The glass under the pointer rises as if lifted for a toast; its neighbours
 * settle back in turn, staggered outwards from it. Its rim takes the bright
 * stroke and its name goes to the read-out. The slider is how high it rises.
 * Built on the Hairline kernel (MIT, Lucas Marques).
 */
(() => {
const {
  Cam, clamp, circ, fit, hull, poly, proj, facing, rings, prism, ringAt,
  solid, put, mk, tween, tset, tval, tdone, disposer, pointer, register,
} = HL;

// each glass: where it stands on the board (x), its name, and its parts as stacks of [z, r] rings
const GLASSES = [
  { x: 0, name: "소주잔", parts: [[[0, 5.2], [1.6, 5.6], [14, 7.4]]] },
  { x: 27, name: "맥주잔", parts: [[[0, 7], [2, 7.3], [32, 9.6], [38, 9.4]]] },
  { x: 60, name: "막걸리 사발", parts: [[[0, 6], [1.5, 6.2], [3, 9.5], [8, 13.2], [12, 14]]] },
  { x: 94, name: "와인잔", parts: [
    [[0, 7.4], [1.4, 7.4]],
    [[1.4, 1.3], [16, 1.3]],
    [[15, 2.6], [19, 7.2], [25, 8.6], [32, 7.2]],
  ] },
];
const B0 = -16, B1 = 112, BY = 17, BH = 4;

const offset = (ring, x) => ring.map((q) => ({ ...q, u: q.u + x }));

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let lift = value;

  const C = Cam(45, 0.5, 1.95);
  fit(C, [[B0, -BY, -BH], [B1, BY, -BH], [B0, BY, -BH], [B1, -BY, 0], [0, 0, 14 + 30], [27, 0, 38 + 30], [94, 0, 32 + 30]], 200, 172);
  const P = proj(C), front = facing(C);

  const g = mk("g", {}, svg);
  // the board: one rounded slab, painted first
  const [bring, binner] = rings(B0, -BY, B1, BY, 6, 1.6);
  put(solid(g), prism(P, front, bring, binner, -BH, 0));

  // the glasses, far to near (ascending x)
  const RING = circ(1, 40);
  const items = GLASSES.map((gl) => {
    const grp = mk("g", {}, g);
    const parts = gl.parts.map(() => mk("path", { class: "sil" }, grp));
    const top = gl.parts[gl.parts.length - 1], [zt, rt] = top[top.length - 1];
    const rim = mk("path", { class: "nf" }, grp);
    const inner = mk("path", { class: "nf lo" }, grp);
    return { gl, parts, rim, inner, zt, rt, z: tween(0), last: null };
  });

  function draw(it, dz) {
    if (it.last === dz) return;
    it.last = dz;
    const x = it.gl.x;
    it.gl.parts.forEach((stack, k) => {
      const pts = stack.flatMap(([z, r]) => ringAt(P, offset(RING.map((q) => ({ ...q, u: q.u * r, v: q.v * r })), x), z + dz));
      it.parts[k].setAttribute("d", poly(hull(pts)));
    });
    const ringR = (r) => offset(RING.map((q) => ({ ...q, u: q.u * r, v: q.v * r })), x);
    it.rim.setAttribute("d", poly(ringAt(P, ringR(it.rt), it.zt + dz)));
    it.inner.setAttribute("d", poly(ringAt(P, ringR(Math.max(1, it.rt - 1.2)), it.zt + dz - 0.6)));
  }

  const L = register(stage, (_dt, now) => {
    let moving = false;
    items.forEach((it) => { draw(it, tval(it.z, now)); if (!tdone(it.z, now)) moving = true; });
    return moving;
  });
  bag.add(L.unregister);

  // hit test on the REST pose: the glass whose resting centre is nearest the pointer, inside the shelf's band
  const centres = items.map((it) => P(it.gl.x, 0, it.zt / 2));
  const bandTop = Math.min(...items.map((it) => P(it.gl.x, 0, it.zt + 6)[1]));
  const bandBot = P(B1, BY, -BH)[1] + 6;
  function hit([x, y]) {
    if (y < bandTop - 30 || y > bandBot) return -1;
    let best = -1, bd = Infinity;
    centres.forEach((c, i) => { const d = Math.abs(c[0] - x); if (d < bd) { bd = d; best = i; } });
    return bd < 34 ? best : -1;
  }

  let act = -2;
  const STEP = 45;
  function setActive(a) {
    if (a === act) return;
    const now = performance.now(), from = a >= 0 ? a : Math.max(0, act);
    act = a;
    items.forEach((it, i) => {
      tset(it.z, i === a ? lift : 0, now, Math.abs(i - from) * STEP);
      const on = a >= 0 ? i === a : i === 0;
      it.rim.classList.toggle("hi", on);
      it.parts.forEach((p) => p.classList.toggle("hi", a >= 0 && i === a));
    });
    read.textContent = a < 0 ? "rest" : items[a].gl.name;
    L.wake();
  }
  setActive(-1);

  bag.add(pointer(stage, { move: (p) => setActive(hit(p)), down: (p) => setActive(hit(p)), leave: () => setActive(-1) }));
  bag.add(() => svg.replaceChildren());

  return {
    set: (v) => { lift = clamp(v, 0, 40); if (act >= 0) { const a = act; act = -2; setActive(a); } },
    destroy: bag.dispose,
  };
}

hairline({
  name: "잔 진열대",
  means: "소주잔, 맥주잔, 막걸리 사발, 와인잔. 손을 올린 잔이 건배하듯 들려요.",
  rules: [1, 2, 4, 5],
  range: [10, 18, 28],
  tour: [[150, 150], [205, 175], [260, 200], null],
  mount,
});
})();
