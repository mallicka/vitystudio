import { getStroke } from "perfect-freehand";
import { interpolate } from "flubber";
import {
  dims,
  evaluateSceneAt,
  clamp,
  type Project,
  type Layer,
  type Camera,
} from "./model";
import { moon, orbit, paper } from "./engraving";
import { grade } from "./grade";
type G = CanvasRenderingContext2D;
const shapes = {
  Square: "M-50 -50H50V50H-50Z",
  Circle: "M-50 0A50 50 0 1 0 50 0A50 50 0 1 0 -50 0Z",
  Triangle: "M0 -50L50 50H-50Z",
  Star: "M0 -50L13 -15L50 -15L21 8L32 48L0 24L-32 48L-21 8L-50 -15L-13 -15Z",
};
const morphs = new Map<string, (t: number) => string>();
const arcs = new Map<
  string,
  { path: SVGPathElement; len: number; ink: Path2D }
>();
function arc(d: string) {
  if (!arcs.has(d)) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    arcs.set(d, { path, len: path.getTotalLength(), ink: new Path2D(d) });
  }
  return arcs.get(d)!;
}
function tip(g: G, c: Layer, x: number, y: number) {
  if (c.hand === "None" || c.progress >= 1 || c.intro !== "Draw") return;
  g.save();
  g.translate(x, y);
  g.rotate(0.61);
  g.fillStyle = "#1a2430";
  g.fill(new Path2D("M0 0L-7 -24V-142Q0 -150 7 -142V-24Z"));
  g.fillStyle = "#e7b477";
  g.fill(new Path2D("M0 -4L-6 -24H6Z"));
  g.fillStyle = "#ff9d46";
  g.fillRect(-7, -135, 14, 8);
  if (c.hand === "Hand") {
    g.rotate(-0.61);
    g.lineWidth = 2;
    g.strokeStyle = "#ae7350";
    g.fillStyle = "#edb687";
    const hand = new Path2D(
      "M26 -52 Q-3 -62 0 -39 Q5 -28 22 -35 L42 -22 Q20 -16 13 -24 Q4 -18 18 -4 L46 25 Q58 34 72 36 L124 104 L187 53 L117 -14 Q99 -37 73 -48 Q49 -68 26 -52Z",
    );
    g.fill(hand);
    g.stroke(hand);
    g.stroke(
      new Path2D("M26 -52L65 -26M43 -22Q61 -21 67 -12M14 -23Q28 -33 47 -17"),
    );
    g.fillStyle = "#244a78";
    g.fill(new Path2D("M84 60L144 2L223 91L158 160Z"));
  }
  g.restore();
}
function draw(g: G, c: Layer) {
  const progress = c.intro === "Draw" ? c.progress : 1;
  if (c.kind === "Sketch") {
    const points = c.points.slice(
      0,
      Math.max(1, Math.ceil(progress * c.points.length)),
    );
    if (!points.length) return;
    const outline = getStroke(points, {
      size: c.size,
      simulatePressure: true,
      last: true,
    });
    g.beginPath();
    outline.forEach(([x, y]) => g.lineTo(x, y));
    g.closePath();
    g.fill();
    const [x, y] = points[points.length - 1];
    tip(g, c, x, y);
    return;
  }
  const paths = c.paths.map(arc);
  let left = paths.reduce((a, b) => a + b.len, 0) * progress;
  g.save();
  g.scale(c.w / 24, c.h / 24);
  g.translate(-12, -12);
  g.lineWidth = c.size;
  g.lineCap = "round";
  g.lineJoin = "round";
  let x = 0,
    y = 0;
  for (const { len, path, ink } of paths) {
    if (left <= 0) break;
    if (left >= len) g.stroke(ink);
    else {
      g.beginPath();
      for (let i = 0; i <= left; i += 0.1) {
        const p = path.getPointAtLength(i);
        g.lineTo(p.x, p.y);
      }
      g.stroke();
    }
    const pt = path.getPointAtLength(Math.min(len, left));
    x = pt.x;
    y = pt.y;
    left -= len;
  }
  g.restore();
  tip(g, c, (x / 24 - 0.5) * c.w, (y / 24 - 0.5) * c.h);
}
function graph(g: G, c: Layer) {
  const { data, w, h, progress, color } = c;
  if (!data.length) return;
  const step = w / data.length,
    peak = Math.max(1, ...data.map((d) => d[1])),
    palette = [color, "#f09c44", "#46b5a0", "#ee6d60", "#6895e1"];
  g.font = "bold 21px Helvetica Neue";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineWidth = 4;
  if (c.kind === "Pie") {
    let a = -Math.PI / 2;
    const total = data.reduce((n, d) => n + Math.max(0, d[1]), 0) || 1,
      r = Math.min(w, h) / 2;
    data.forEach(([label, v], i) => {
      const end = a + (Math.PI * 2 * progress * Math.max(0, v)) / total;
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, r, a, end);
      g.fillStyle = palette[i % 5];
      g.fill();
      g.fillStyle = "white";
      g.fillText(
        label,
        0.68 * r * Math.cos((a + end) / 2),
        0.68 * r * Math.sin((a + end) / 2),
        r * 0.58,
      );
      a = end;
    });
    return;
  }
  g.translate(-w / 2, h / 2 - 35);
  const milestone = c.kind === "Milestones";
  g.beginPath();
  data.forEach((d, i) => {
    const x = (i + 0.5) * step,
      y = milestone ? -h / 2 + 35 : ((-(h - 70) * d[1]) / peak) * progress;
    if (c.kind === "Bars") {
      g.beginPath();
      g.roundRect(x - step * 0.32, y, step * 0.64, -y, 6);
      g.fill();
    } else g.lineTo(x, y);
  });
  if (c.kind !== "Bars") {
    g.save();
    g.setLineDash([w * progress * 1.6, 100000]);
    g.stroke();
    g.restore();
  }
  data.forEach(([label, v, desc], i) => {
    if (milestone && progress * data.length < i) return;
    const x = (i + 0.5) * step,
      y = milestone ? -h / 2 + 35 : ((-(h - 70) * v) / peak) * progress;
    if (c.kind !== "Bars") {
      g.beginPath();
      g.arc(x, y, 9, 0, Math.PI * 2);
      g.fill();
    }
    g.fillText(label, x, milestone ? y - 37 : 24, step * 0.92);
    g.fillText(
      milestone ? desc : String(Math.round(v * progress)),
      x,
      milestone ? y + 42 : y - 22,
      step * 0.95,
    );
  });
}
function caption(g: G, c: Layer) {
  const words = c.text.trim().split(/\s+/);
  const active =
    c.times.length === words.length
      ? Math.max(0, c.times.filter((n) => n <= c.elapsed).length - 1)
      : Math.floor(c.u * words.length);
  g.font = "bold " + c.size + "px Helvetica Neue";
  g.textBaseline = "middle";
  const width = g.measureText(c.text).width || 1;
  g.scale(Math.min(1, c.w / width), Math.min(1, c.w / width));
  g.fillStyle = c.style === "Editorial" ? c.color : "#111820df";
  g.beginPath();
  g.roundRect(-width / 2 - 18, -c.size * 0.75, width + 36, c.size * 1.5, 10);
  g.fill();
  let x = -width / 2;
  words.forEach((word, i) => {
    const w = g.measureText(word).width;
    g.save();
    g.translate(x + w / 2, 0);
    g.textAlign = "center";
    if (i === active && c.style === "Pop") g.scale(1.17, 1.17);
    g.fillStyle = i === active && c.style !== "Editorial" ? c.color : "#ffffff";
    g.fillText(word, 0, 0);
    g.restore();
    x += g.measureText(word + " ").width;
  });
}
export function cameraMatrix(
  p: Project,
  cam: Pick<Camera, "x" | "y" | "zoom" | "angle">,
) {
  const [w, h] = dims(p);
  return new DOMMatrix()
    .translate(w / 2, h / 2)
    .scale(cam.zoom)
    .rotate(-cam.angle)
    .translate(-w / 2 - cam.x, -h / 2 - cam.y);
}
export function matrix(c: Layer, cam: DOMMatrix) {
  return (c.kind === "Caption" ? new DOMMatrix() : cam)
    .translate(c.x, c.y)
    .rotate(c.angle)
    .scale(c.scale);
}
export type Sources = Map<
  string,
  HTMLImageElement | HTMLVideoElement | HTMLAudioElement
>;
export function render(
  canvas: HTMLCanvasElement,
  p: Project,
  time: number,
  media: Sources = new Map(),
) {
  const g = canvas.getContext("2d", { willReadFrequently: true })!,
    [w, h] = dims(p),
    k = canvas.width / w;
  g.setTransform(k, 0, 0, k, 0, 0);
  g.fillStyle = p.bg;
  g.fillRect(0, 0, w, h);
  const frame = evaluateSceneAt(p, time),
    cam = cameraMatrix(p, frame.camera);
  for (const c of [
    ...frame.layers.filter((c) => c.kind !== "Caption"),
    ...frame.layers.filter((c) => c.kind === "Caption"),
  ]) {
    g.save();
    const m = matrix(c, cam);
    g.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    g.globalAlpha = c.alpha;
    g.fillStyle = g.strokeStyle = c.color;
    const left = -c.w / 2,
      top = -c.h / 2;
    if (frame.camera.blur && c.kind !== "Caption")
      g.filter = "blur(" + frame.camera.blur * k + "px)";
    if (c.paper) {
      g.shadowBlur = 11 * k;
      g.shadowOffsetY = 6 * k;
      g.shadowColor = "#0005";
      g.fillStyle = "white";
      g.fillRect(left - 12, top - 12, c.w + 24, c.h + 24);
      g.shadowColor = "transparent";
      g.fillStyle = c.color;
    }
    if (c.intro === "Sweep") {
      g.beginPath();
      g.rect(left - 5, top - 5, (c.w + 10) * c.progress, c.h + 10);
      g.clip();
    }
    switch (c.kind) {
      case "Orbit":
        g.scale(c.w / 604, c.h / 584);
        orbit(g, c.u);
        break;
      case "Moon":
        g.drawImage(moon(), left, top, c.w, c.h);
        break;
      case "Text":
      case "Counter": {
        const lines =
          c.kind === "Counter"
            ? [String(Math.round(c.dx + (c.dy - c.dx) * c.u))]
            : c.text.split("\n");
        g.font =
          (c.italic ? "italic " : "") +
          (c.bold ? "bold " : "") +
          c.size +
          'px "' +
          c.font.replaceAll('"', "") +
          '", sans-serif';
        g.textAlign = "center";
        g.textBaseline = "middle";
        lines.forEach((s, i) =>
          g.fillText(s, 0, (i - (lines.length - 1) / 2) * c.size * 1.06, c.w),
        );
        break;
      }
      case "Vector":
      case "Sketch":
        draw(g, c);
        break;
      case "Shape": {
        const from = shapes[c.shape];
        let path = from;
        if (c.morph !== "None") {
          const to = shapes[c.morph],
            key = from + to;
          if (!morphs.has(key)) morphs.set(key, interpolate(from, to));
          path = morphs.get(key)!(clamp(c.progress));
        }
        g.scale(c.w / 100, c.h / 100);
        g.fill(new Path2D(path));
        break;
      }
      case "Caption":
        caption(g, c);
        break;
      case "Image":
      case "Video": {
        const el = media.get(c.id);
        if (el instanceof HTMLImageElement || el instanceof HTMLVideoElement) {
          const [iw, ih] =
            el instanceof HTMLVideoElement
              ? [el.videoWidth, el.videoHeight]
              : [el.naturalWidth, el.naturalHeight];
          if (iw && ih) {
            const scale = Math.min(c.w / iw, c.h / ih);
            g.drawImage(
              grade(el, c, iw, ih),
              (-iw * scale) / 2,
              (-ih * scale) / 2,
              iw * scale,
              ih * scale,
            );
          }
        }
        break;
      }
      default:
        graph(g, c);
    }
    g.restore();
  }
  if (p.grain) paper(g, w, h);
  return frame;
}
