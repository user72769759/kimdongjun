/* KDJ — Earth
   A shaded 3D globe drawn pixel by pixel on a canvas. No libraries.
   Land outlines: Natural Earth 1:110m via the world-atlas package. */
(() => {
  const LAND_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2/land-110m.json";

  const TW = 2048, TH = 1024, TMASK = TW - 1; // equirectangular land texture
  const TILT = -23.4 * Math.PI / 180;         // axial tilt, north leans right
  const PITCH = 12 * Math.PI / 180;           // north pole leans toward viewer
  const START_LON = 132;                      // East Asia faces you first
  const SPEED = 360 / 90;                     // degrees per second (one turn / 90 s)

  // monochrome palette
  const SEA = [236, 235, 232];
  const LAND = [148, 147, 143];

  const wrap = document.querySelector(".globe");
  const canvas = document.getElementById("globe");
  const ctx = canvas.getContext("2d");

  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  let N = 0, img, px;          // canvas size, ImageData, its bytes
  let count = 0;               // pixels on the sphere
  let pIdx, pU, pRow, pShade, pAlpha;
  let mask = new Uint8Array(TW * TH); // land coverage 0..255
  let landFade = 0, hasLand = false;

  let rot = START_LON / 360 * TW; // texture offset in texels
  let vel = 0;                     // extra velocity from dragging (texels / s)

  /* ── sphere lookup tables, rebuilt on resize ── */
  function build() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const css = canvas.clientWidth;
    N = Math.min(Math.round(css * dpr), 1100);
    canvas.width = canvas.height = N;
    img = ctx.createImageData(N, N);
    px = img.data;

    const R = N / 2 - 1;
    const c = N / 2;
    const cosT = Math.cos(TILT), sinT = Math.sin(TILT);
    const cosP = Math.cos(PITCH), sinP = Math.sin(PITCH);
    let L = [-0.55, 0.62, 0.56];
    const ll = Math.hypot(...L); L = L.map((v) => v / ll);

    const max = N * N;
    pIdx = new Uint32Array(max);
    pU = new Float32Array(max);
    pRow = new Uint32Array(max);
    pShade = new Float32Array(max);
    pAlpha = new Uint8Array(max);
    count = 0;

    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const dx = (x + 0.5 - c), dy = (c - y - 0.5);
        const d = Math.hypot(dx, dy);
        const a = Math.max(0, Math.min(1, R - d + 0.5));
        if (a <= 0) continue;

        const nx = dx / R, ny = dy / R;
        const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));

        // view → earth frame: undo screen roll, then pitch
        const x1 = nx * cosT + ny * sinT;
        const y1 = -nx * sinT + ny * cosT;
        const y2 = y1 * cosP + nz * sinP;
        const z2 = -y1 * sinP + nz * cosP;

        const lat = Math.asin(Math.max(-1, Math.min(1, y2)));
        const lon = Math.atan2(x1, z2);

        const v = Math.min(TH - 1, Math.max(0, Math.floor((0.5 - lat / Math.PI) * TH)));
        const u = (lon / (2 * Math.PI) + 0.5) * TW;

        // light: soft diffuse + ambient, gentle limb darkening
        const diff = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
        const shade = 0.6 + 0.42 * Math.pow(diff, 0.9) - 0.05 * (1 - nz);

        pIdx[count] = (y * N + x) * 4;
        pU[count] = u + TW * 4; // keep positive before masking
        pRow[count] = v * TW;
        pShade[count] = shade;
        pAlpha[count] = Math.round(a * 255);
        count++;
      }
    }
  }

  /* ── draw one frame ── */
  function draw() {
    const off = rot;
    const lf = landFade / 65025; // mask 0..255 × fade 0..255 → 0..1
    for (let k = 0; k < count; k++) {
      const u = pU[k] + off;
      const ui = Math.floor(u);
      const f = u - ui;
      const row = pRow[k];
      const m = (mask[row + (ui & TMASK)] * (1 - f) + mask[row + ((ui + 1) & TMASK)] * f) * lf;
      const s = pShade[k];
      const i = pIdx[k];
      px[i]     = (SEA[0] + (LAND[0] - SEA[0]) * m) * s;
      px[i + 1] = (SEA[1] + (LAND[1] - SEA[1]) * m) * s;
      px[i + 2] = (SEA[2] + (LAND[2] - SEA[2]) * m) * s;
      px[i + 3] = pAlpha[k];
    }
    ctx.putImageData(img, 0, 0);
  }

  /* ── land texture from TopoJSON ── */
  function decodeArcs(topo) {
    const [sx, sy] = topo.transform ? topo.transform.scale : [1, 1];
    const [tx, ty] = topo.transform ? topo.transform.translate : [0, 0];
    return topo.arcs.map((arc) => {
      let x = 0, y = 0;
      return arc.map(([dx, dy]) => {
        if (topo.transform) { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; }
        return [dx, dy];
      });
    });
  }

  function ringFrom(arcIdx, arcs) {
    const out = [];
    arcIdx.forEach((i, n) => {
      const a = i < 0 ? arcs[~i].slice().reverse() : arcs[i];
      a.forEach((p, j) => { if (n === 0 || j > 0) out.push(p); });
    });
    return out;
  }

  function polygons(topo, arcs) {
    const polys = [];
    const walk = (g) => {
      if (g.type === "GeometryCollection") g.geometries.forEach(walk);
      else if (g.type === "Polygon") polys.push(g.arcs.map((r) => ringFrom(r, arcs)));
      else if (g.type === "MultiPolygon") g.arcs.forEach((p) => polys.push(p.map((r) => ringFrom(r, arcs))));
    };
    walk(topo.objects.land);
    return polys;
  }

  // unwrap a ring across the antimeridian; close rings that circle a pole
  function unwrap(ring) {
    const out = [];
    let prev = null, shift = 0;
    for (const [lon, lat] of ring) {
      if (prev !== null) {
        const d = lon - prev;
        if (d > 180) shift -= 360;
        else if (d < -180) shift += 360;
      }
      out.push([lon + shift, lat]);
      prev = lon;
    }
    const span = out[out.length - 1][0] - out[0][0];
    if (Math.abs(span) > 180) {
      const meanLat = out.reduce((s, p) => s + p[1], 0) / out.length;
      const pole = meanLat < 0 ? -90 : 90;
      out.push([out[out.length - 1][0], pole], [out[0][0], pole]);
    }
    return out;
  }

  function bakeMask(polys) {
    const t = document.createElement("canvas");
    t.width = TW; t.height = TH;
    const g = t.getContext("2d");
    g.fillStyle = "#000"; g.fillRect(0, 0, TW, TH);
    g.fillStyle = "#fff";
    const X = (lon) => (lon / 360 + 0.5) * TW;
    const Y = (lat) => (0.5 - lat / 180) * TH;

    for (const poly of polys) {
      const rings = poly.map(unwrap);
      for (const o of [-360, 0, 360]) {
        g.beginPath();
        for (const r of rings) {
          r.forEach(([lon, lat], j) => {
            j ? g.lineTo(X(lon + o), Y(lat)) : g.moveTo(X(lon + o), Y(lat));
          });
          g.closePath();
        }
        g.fill("evenodd");
      }
    }
    const d = g.getImageData(0, 0, TW, TH).data;
    for (let i = 0; i < TW * TH; i++) mask[i] = d[i * 4];
  }

  async function loadLand() {
    try {
      const res = await fetch(LAND_URL);
      if (!res.ok) throw new Error(res.status);
      const topo = await res.json();
      bakeMask(polygons(topo, decodeArcs(topo)));
      hasLand = true;
    } catch (e) {
      console.warn("Land data unavailable; showing a plain sphere.", e);
    }
  }

  /* ── drag to spin ── */
  let dragging = false, lastX = 0, lastT = 0;
  canvas.addEventListener("pointerdown", (e) => {
    dragging = true; lastX = e.clientX; lastT = performance.now();
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const now = performance.now();
    const texPerPx = (TW / 2) / (canvas.clientWidth * Math.PI / 2); // ~1:1 at the centre
    const d = (e.clientX - lastX) * texPerPx;
    rot -= d;
    vel = -d / Math.max(1, now - lastT) * 1000;
    lastX = e.clientX; lastT = now;
  });
  const end = () => { dragging = false; };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);

  /* ── loop ── */
  let prevT = performance.now();
  function frame(t) {
    const dt = Math.min(0.05, (t - prevT) / 1000);
    prevT = t;
    if (!dragging) {
      rot -= (reduced ? 0 : SPEED / 360 * TW) * dt + vel * dt;
      vel *= Math.pow(0.04, dt); // inertia fades
    }
    rot = ((rot % TW) + TW) % TW;
    if (hasLand && landFade < 255) landFade = Math.min(255, landFade + 255 * dt / 1.2);
    draw();
    requestAnimationFrame(frame);
  }

  build();
  addEventListener("resize", () => { build(); draw(); });
  loadLand().then(() => { if (reduced) landFade = 255; });
  requestAnimationFrame(() => wrap.classList.add("on"));
  requestAnimationFrame(frame);
})();
