/* KDJ — Earth
   A 3D globe drawn pixel by pixel on a canvas. No libraries.
   Land outlines: Natural Earth 1:110m via the world-atlas package.
   Colours are painted procedurally to look like a satellite view. */
(() => {
  const LAND_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2/land-110m.json";

  const TW = 2048, TH = 1024, TMASK = TW - 1; // equirectangular texture
  const TILT = -23.4 * Math.PI / 180;         // axial tilt, north leans right
  const PITCH = 12 * Math.PI / 180;           // north pole leans toward viewer
  const START_LON = 132;                      // East Asia faces you first
  const SPEED = 360 / 90;                     // degrees per second (one turn / 90 s)

  /* ── palette (satellite-like) ── */
  const C = {
    deep:     [8, 34, 76],      // open ocean
    shallow:  [22, 78, 120],    // coastal shelf
    seaIce:   [226, 234, 240],
    rain:     [30, 66, 28],     // tropical forest
    savanna:  [112, 114, 58],
    steppe:   [150, 136, 92],
    temperate:[58, 88, 42],
    boreal:   [36, 58, 34],
    tundra:   [118, 112, 92],
    desert:   [204, 174, 124],
    ice:      [242, 246, 250],
    atmo:     [150, 196, 245],  // rim haze
  };

  const wrap = document.querySelector(".globe");
  const canvas = document.getElementById("globe");
  const ctx = canvas.getContext("2d");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  let N = 0, img, px;
  let count = 0;
  let pIdx, pU, pRow, pShade, pAlpha, pRim, pSpec;

  // colour texture + land coverage (for ocean glint)
  const texR = new Uint8Array(TW * TH);
  const texG = new Uint8Array(TW * TH);
  const texB = new Uint8Array(TW * TH);
  const mask = new Uint8Array(TW * TH);

  let rot = START_LON / 360 * TW;
  let vel = 0;

  /* ── helpers ── */
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

  // soft rectangle in lon/lat, f = feather in degrees
  const box = (lon, lat, lo0, lo1, la0, la1, f = 5) =>
    smooth(lo0 - f, lo0 + f, lon) * (1 - smooth(lo1 - f, lo1 + f, lon)) *
    smooth(la0 - f, la0 + f, lat) * (1 - smooth(la1 - f, la1 + f, lat));

  // cheap value noise
  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  function vnoise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  const fbm = (x, y) => vnoise(x, y) * 0.6 + vnoise(x * 2.3, y * 2.3) * 0.3 + vnoise(x * 5.1, y * 5.1) * 0.1;

  /* ── land colour by latitude, region and noise ── */
  function landColor(lon, lat) {
    const a = Math.abs(lat);
    const n = fbm(lon / 9, lat / 9);

    // latitude bands
    let c = C.rain;
    c = mix(c, C.savanna, smooth(8, 16, a + (n - 0.5) * 8));
    c = mix(c, C.steppe, smooth(20, 28, a + (n - 0.5) * 8));
    c = mix(c, C.temperate, smooth(32, 40, a + (n - 0.5) * 8));
    c = mix(c, C.boreal, smooth(50, 58, a + (n - 0.5) * 6));
    c = mix(c, C.tundra, smooth(64, 70, a + (n - 0.5) * 6));

    // deserts
    const desert = Math.max(
      box(lon, lat, -17, 33, 16, 31, 5),      // Sahara
      box(lon, lat, 35, 58, 14, 31, 4),       // Arabia
      box(lon, lat, 52, 72, 25, 40, 4) * 0.7, // Iran / Thar fringe
      box(lon, lat, 75, 112, 37, 46, 4) * 0.8,// Taklamakan / Gobi
      box(lon, lat, 117, 142, -31, -20, 5),   // Australian interior
      box(lon, lat, 12, 25, -28, -19, 3) * 0.8,// Kalahari / Namib
      box(lon, lat, -118, -104, 26, 37, 3) * 0.7, // US southwest
      box(lon, lat, -72, -67, -27, -16, 2) * 0.8, // Atacama
      box(lon, lat, -72, -64, -50, -38, 3) * 0.6  // Patagonia
    );
    c = mix(c, C.desert, clamp01(desert * (0.75 + n * 0.5)));

    // ice sheets
    const ice = Math.max(
      box(lon, lat, -55, -20, 62, 85, 4),     // Greenland
      smooth(-64, -68, lat),                  // Antarctica
      smooth(78, 82, lat)
    );
    c = mix(c, C.ice, ice);

    // texture variation
    const k = 0.86 + n * 0.28;
    return [c[0] * k, c[1] * k, c[2] * k];
  }

  function oceanColor(lat, near) {
    let c = mix(C.deep, C.shallow, near);
    c = mix(c, C.seaIce, smooth(76, 84, Math.abs(lat)) * (lat > 0 ? 0.9 : 0.6));
    return c;
  }

  function bakeColor(blur) {
    for (let v = 0; v < TH; v++) {
      const lat = 90 - (v + 0.5) / TH * 180;
      for (let u = 0; u < TW; u++) {
        const i = v * TW + u;
        const lon = (u + 0.5) / TW * 360 - 180;
        const m = mask[i] / 255;
        const near = blur ? Math.min(1, Math.pow(blur[i] / 255, 0.8) * 1.1) : 0;
        let c = oceanColor(lat, near);
        if (m > 0) c = mix(c, landColor(lon, lat), m);
        texR[i] = c[0]; texG[i] = c[1]; texB[i] = c[2];
      }
    }
  }

  /* ── sphere lookup tables, rebuilt on resize ── */
  function build() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    N = Math.min(Math.round(canvas.clientWidth * dpr), 1100);
    canvas.width = canvas.height = N;
    img = ctx.createImageData(N, N);
    px = img.data;

    const R = N / 2 - 1, c = N / 2;
    const cosT = Math.cos(TILT), sinT = Math.sin(TILT);
    const cosP = Math.cos(PITCH), sinP = Math.sin(PITCH);
    let L = [-0.55, 0.55, 0.63];
    const ll = Math.hypot(...L); L = L.map((v) => v / ll);
    // half-vector for specular (viewer at +z)
    let H = [L[0], L[1], L[2] + 1];
    const hl = Math.hypot(...H); H = H.map((v) => v / hl);

    const max = N * N;
    pIdx = new Uint32Array(max); pU = new Float32Array(max); pRow = new Uint32Array(max);
    pShade = new Float32Array(max); pAlpha = new Uint8Array(max);
    pRim = new Float32Array(max); pSpec = new Float32Array(max);
    count = 0;

    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const dx = x + 0.5 - c, dy = c - y - 0.5;
        const d = Math.hypot(dx, dy);
        const a = clamp01(R - d + 0.5);
        if (a <= 0) continue;

        const nx = dx / R, ny = dy / R;
        const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));

        const x1 = nx * cosT + ny * sinT;
        const y1 = -nx * sinT + ny * cosT;
        const y2 = y1 * cosP + nz * sinP;
        const z2 = -y1 * sinP + nz * cosP;

        const lat = Math.asin(Math.max(-1, Math.min(1, y2)));
        const lon = Math.atan2(x1, z2);

        const v = Math.min(TH - 1, Math.max(0, Math.floor((0.5 - lat / Math.PI) * TH)));
        const u = (lon / (2 * Math.PI) + 0.5) * TW;

        const diff = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
        const spec = Math.pow(Math.max(0, nx * H[0] + ny * H[1] + nz * H[2]), 60);

        pIdx[count] = (y * N + x) * 4;
        pU[count] = u + TW * 4;
        pRow[count] = v * TW;
        pShade[count] = 0.36 + 0.82 * Math.pow(diff, 0.85);
        pRim[count] = 0.6 * Math.pow(1 - nz, 2.4);
        pSpec[count] = spec * 70;
        pAlpha[count] = Math.round(a * 255);
        count++;
      }
    }
  }

  /* ── draw one frame ── */
  function draw() {
    const off = rot;
    const [ar, ag, ab] = C.atmo;
    for (let k = 0; k < count; k++) {
      const u = pU[k] + off;
      const ui = Math.floor(u), f = u - ui, g = 1 - f;
      const row = pRow[k];
      const i0 = row + (ui & TMASK), i1 = row + ((ui + 1) & TMASK);

      const s = pShade[k];
      const sea = 1 - (mask[i0] * g + mask[i1] * f) / 255;
      const sp = pSpec[k] * sea;
      let r = (texR[i0] * g + texR[i1] * f) * s + sp;
      let gg = (texG[i0] * g + texG[i1] * f) * s + sp;
      let b = (texB[i0] * g + texB[i1] * f) * s + sp;

      const rim = pRim[k];
      r += (ar - r) * rim; gg += (ag - gg) * rim; b += (ab - b) * rim;

      const i = pIdx[k];
      px[i] = r; px[i + 1] = gg; px[i + 2] = b; px[i + 3] = pAlpha[k];
    }
    ctx.putImageData(img, 0, 0);
  }

  /* ── TopoJSON → land mask ── */
  function decodeArcs(topo) {
    const t = topo.transform;
    return topo.arcs.map((arc) => {
      if (!t) return arc;
      let x = 0, y = 0;
      return arc.map(([dx, dy]) => {
        x += dx; y += dy;
        return [x * t.scale[0] + t.translate[0], y * t.scale[1] + t.translate[1]];
      });
    });
  }

  function ringFrom(idx, arcs) {
    const out = [];
    idx.forEach((i, n) => {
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
    if (Math.abs(out[out.length - 1][0] - out[0][0]) > 180) {
      const meanLat = out.reduce((s, p) => s + p[1], 0) / out.length;
      const pole = meanLat < 0 ? -90 : 90;
      out.push([out[out.length - 1][0], pole], [out[0][0], pole]);
    }
    return out;
  }

  function bakeLand(polys) {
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
          r.forEach(([lon, lat], j) => (j ? g.lineTo(X(lon + o), Y(lat)) : g.moveTo(X(lon + o), Y(lat))));
          g.closePath();
        }
        g.fill("evenodd");
      }
    }
    const d = g.getImageData(0, 0, TW, TH).data;
    for (let i = 0; i < TW * TH; i++) mask[i] = d[i * 4];

    // blurred copy → shallow coastal water
    let blur = null;
    try {
      const b = document.createElement("canvas");
      b.width = TW; b.height = TH;
      const bg = b.getContext("2d");
      bg.filter = "blur(16px)";
      bg.drawImage(t, 0, 0);
      const bd = bg.getImageData(0, 0, TW, TH).data;
      blur = new Uint8Array(TW * TH);
      for (let i = 0; i < TW * TH; i++) blur[i] = bd[i * 4];
    } catch (e) { /* no canvas filter: skip shallows */ }

    bakeColor(blur);
  }

  async function loadLand() {
    try {
      const res = await fetch(LAND_URL);
      if (!res.ok) throw new Error(res.status);
      const topo = await res.json();
      bakeLand(polygons(topo, decodeArcs(topo)));
    } catch (e) {
      console.warn("Land data unavailable; showing ocean only.", e);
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
    const texPerPx = (TW / 2) / (canvas.clientWidth * Math.PI / 2);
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
      vel *= Math.pow(0.04, dt);
    }
    rot = ((rot % TW) + TW) % TW;
    draw();
    requestAnimationFrame(frame);
  }

  bakeColor(null); // ocean-only until land arrives
  build();
  addEventListener("resize", () => { build(); draw(); });

  // reveal once land is painted (or after 2.5 s regardless)
  const show = () => wrap.classList.add("on");
  const fallback = setTimeout(show, 2500);
  loadLand().then(() => { clearTimeout(fallback); show(); });

  requestAnimationFrame(frame);
})();
