/* KDJ — Kim Dongjun */
(() => {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ── clock / year ── */
  const clocks = document.querySelectorAll(".js-clock");
  const pad = (n) => String(n).padStart(2, "0");
  const tick = () => {
    const d = new Date();
    const t = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    clocks.forEach((el) => (el.textContent = t));
  };
  tick();
  setInterval(tick, 1000);
  document.querySelectorAll(".js-year").forEach((el) => (el.textContent = new Date().getFullYear()));

  /* ── scroll reveal ── */
  const items = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && !reduced) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            const i = [...e.target.parentElement.children].indexOf(e.target);
            e.target.style.transitionDelay = `${Math.min(i, 6) * 90}ms`;
            e.target.classList.add("is-in");
            io.unobserve(e.target);
          }
        });
      },
      { threshold: 0.15 }
    );
    items.forEach((el) => io.observe(el));
  } else {
    items.forEach((el) => el.classList.add("is-in"));
  }

  /* ── hero dust: slow sand drifting around the black sun ── */
  const canvas = document.querySelector(".hero__dust");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  let w, h, dpr, grains = [];
  let running = true;

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.round(Math.min(260, (w * h) / 6500));
    grains = Array.from({ length: count }, () => spawn(true));
  };

  const spawn = (anywhere) => ({
    x: anywhere ? Math.random() * w : -10,
    y: Math.random() * h,
    r: Math.random() * 1.1 + 0.2,
    vx: Math.random() * 0.35 + 0.08,
    vy: (Math.random() - 0.5) * 0.08,
    a: Math.random() * 0.5 + 0.1,
    p: Math.random() * Math.PI * 2,
  });

  const draw = () => {
    if (!running) return;
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2;
    const R = Math.min(Math.min(w, h) * 0.32, 310);

    for (const g of grains) {
      g.p += 0.01;
      g.x += g.vx;
      g.y += g.vy + Math.sin(g.p) * 0.06;

      // gentle deflection around the sun
      const dx = g.x - cx, dy = g.y - cy;
      const dist = Math.hypot(dx, dy);
      if (dist < R * 1.25) {
        const f = (R * 1.25 - dist) / (R * 1.25);
        g.y += (dy / (dist || 1)) * f * 0.9;
      }
      if (g.x > w + 10) Object.assign(g, spawn(false));

      // hidden behind the disc
      if (dist < R) continue;

      ctx.globalAlpha = g.a;
      ctx.fillStyle = "#e8e3d8";
      ctx.beginPath();
      ctx.arc(g.x, g.y, g.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(draw);
  };

  resize();
  window.addEventListener("resize", resize);

  if (reduced) {
    running = true;
    draw();
    running = false;
    return;
  }

  // pause when the hero is off-screen
  new IntersectionObserver(([e]) => {
    const was = running;
    running = e.isIntersecting;
    if (running && !was) requestAnimationFrame(draw);
  }).observe(canvas);

  requestAnimationFrame(draw);
})();
