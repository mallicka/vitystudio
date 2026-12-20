// Procedural print plates. A seeded generator keeps texture stationary between frames.
type C = CanvasRenderingContext2D;
function random(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
}
function plate(w: number, h = w) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas.getContext("2d")!;
}
let globe: HTMLCanvasElement | undefined, grain: HTMLCanvasElement | undefined;
export function paper(g: C, w: number, h: number) {
  if (!grain) {
    const c = plate(480),
      r = random(1),
      d = c.createImageData(480, 480);
    for (let i = 0; i < d.data.length; i += 4) {
      const f = r() > 0.5 ? 255 : 0;
      d.data.set([f, f, f, r() * 19], i);
    }
    c.putImageData(d, 0, 0);
    grain = c.canvas;
  }
  g.fillStyle = g.createPattern(grain, "repeat")!;
  g.fillRect(0, 0, w, h);
}
function disk(c: C, x: number, y: number, r: number) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}
export function moon() {
  if (globe) return globe;
  const g = plate(1200),
    r = random(83);
  g.translate(600, 600);
  g.fillStyle = "#e9e5d7";
  disk(g, 0, 0, 594);
  g.clip();
  // Layered sinusoidal terrain plus impact basins and grazing light.
  const basins = [
    [0.34, -0.24, 0.23],
    [-0.38, -0.38, 0.28],
    [0.01, -0.43, 0.16],
    [-0.67, -0.07, 0.24],
    [0.13, -0.04, 0.22],
    [0.72, -0.34, 0.1],
    [0.5, 0.1, 0.19],
    [-0.35, 0.21, 0.17],
    [-0.58, 0.21, 0.14],
  ];
  const ink = "#192e43";
  g.fillStyle = ink;
  for (let y = -594; y <= 594; y += 3) {
    let streak = 0;
    for (let x = -594; x <= 594; x += 2) {
      const u = x / 594,
        v = y / 594,
        l = 1 - u * u - v * v;
      if (l <= 0) continue;
      const n = (f: number) =>
        Math.sin(u * f + Math.cos(2 * v * f)) *
        Math.cos(v * f + Math.sin(1.3 * u * f));
      const noise =
        n(15) * 0.11 +
        n(37) * 0.11 +
        n(71) * 0.09 +
        n(128) * 0.11 +
        n(298) * 0.12;
      let density =
        0.07 + 0.49 * (1 - Math.sqrt(l)) + 0.43 * u + 0.14 * v + noise;
      for (const [a, b, s] of basins) {
        const d = (u - a) ** 2 + (v - b) ** 2;
        if (d < s * s * (1 + noise * 2)) density += 0.34 + 0.12 * n(33);
      }
      const mark = r() < density + 0.11 * Math.sin(y * 0.46 + x * 0.09);
      if (mark) streak++;
      if (!mark && streak) {
        g.fillRect(x - streak * 2, y, streak * 2 + r() * 2, 1.7 + r() * 1.8);
        streak = 0;
      }
    }
  }
  for (let i = 0; i < 2600; i++) {
    const a = 6.28 * r(),
      d = Math.sqrt(r()) * 587,
      x = d * Math.cos(a),
      y = d * Math.sin(a),
      s = 1.1 + Math.pow(r(), 9) * 22;
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.scale(Math.max(0.2, Math.sqrt(1 - (d / 600) ** 2)), 1);
    g.globalAlpha = 0.16 + r() * 0.64;
    g.fillStyle = ink;
    disk(g, 0, 0, s);
    g.fillStyle = "#f8f3df";
    disk(g, s * 0.2, s * 0.15, s * 0.8);
    g.strokeStyle = ink;
    g.lineWidth = 1;
    g.beginPath();
    g.arc(0, 0, s * 1.24, 0, 5);
    g.stroke();
    g.restore();
  }
  g.strokeStyle = ink;
  g.lineWidth = 9;
  g.beginPath();
  g.arc(0, 0, 593, 0, Math.PI * 2);
  g.stroke();
  globe = g.canvas;
  return globe;
}
export function orbit(g: C, u: number) {
  g.strokeStyle = g.fillStyle = "#26384c";
  g.lineWidth = 1.3;
  for (const radius of [222, 263]) {
    g.beginPath();
    g.setLineDash(radius === 263 ? [2, 6] : []);
    g.arc(0, 0, radius, 0, Math.PI * 2);
    g.stroke();
  }
  g.setLineDash([]);
  g.save();
  g.rotate(-0.52);
  g.beginPath();
  g.ellipse(0, 0, 336, 107, 0, 0, Math.PI * 2);
  g.stroke();
  const a = -0.16 + u * Math.PI * 2;
  g.fillStyle = "#d65f27";
  disk(g, 336 * Math.cos(a), 107 * Math.sin(a), 13);
  g.restore();
  for (let i = 0; i < 72; i++) {
    const a = (i * Math.PI) / 36,
      len = i % 6 === 0 ? 14 : 4;
    g.fillStyle = "#22384d";
    g.rotate(Math.PI / 36);
    g.fillRect(0, -234, 1.3, len);
    if (a === 0) disk(g, 0, -263, 5);
  }
  const r = random(19);
  for (let i = 0; i < 40; i++) {
    const a = r() * 6.28,
      d = 248 + r() * 99,
      x = d * Math.cos(a),
      y = d * Math.sin(a);
    if (Math.abs(y) > 311 || Math.abs(x) > 325) continue;
    if (i % 4) disk(g, x, y, r() * 1.9 + 0.7);
    else {
      g.save();
      g.translate(x, y);
      g.scale(0.55 + r(), 0.55 + r());
      g.fill(
        new Path2D("M0 -14 Q1 -1 10 0 Q1 1 0 14 Q-1 1 -10 0 Q-1 -1 0 -14"),
      );
      g.restore();
    }
  }
}
