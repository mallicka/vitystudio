import { z } from "zod";
const num = z.number().min(-100000).max(100000);
const seconds = num.min(0).max(86400);
const hex = z.string().regex(/^#[a-f0-9]{6}$/i);
const key = z.string().regex(/^[0-9a-f-]{36}\.[a-z0-9]{2,5}$/);
export const asset = z.strictObject({
  key,
  name: z.string(),
  kind: z.enum(["image", "video", "audio", "font"]),
  length: seconds,
  sound: z.boolean(),
});
export type Asset = z.infer<typeof asset>;
export const camera = z.strictObject({
  id: z.uuid(),
  time: seconds,
  x: num,
  y: num,
  zoom: num.min(0.1).max(10),
  angle: num,
  blur: num.min(0).max(40),
  ease: z.enum(["Smooth", "Linear", "Hold"]),
});
export type Camera = z.infer<typeof camera>;
export const kinds = [
  "Text",
  "Vector",
  "Sketch",
  "Shape",
  "Moon",
  "Orbit",
  "Bars",
  "Pie",
  "Line",
  "Milestones",
  "Counter",
  "Image",
  "Video",
  "Audio",
  "Caption",
] as const;
export const clip = z.strictObject({
  id: z.uuid(),
  kind: z.enum(kinds),
  name: z.string(),
  text: z.string().max(10000),
  x: num,
  y: num,
  w: num.positive(),
  h: num.positive(),
  angle: num,
  alpha: num.min(0).max(1),
  color: hex,
  start: seconds,
  duration: seconds.positive(),
  enter: seconds,
  exit: seconds,
  offset: seconds,
  intro: z.enum(["None", "Fade", "Draw", "Rise", "Pop", "Sweep"]),
  motion: z.enum(["Still", "Curve", "Orbit", "Drift"]),
  dx: num,
  dy: num,
  bend: num,
  orient: z.boolean(),
  hand: z.enum(["None", "Pen", "Hand"]),
  paper: z.boolean(),
  hidden: z.boolean(),
  font: z.string(),
  size: num.positive(),
  bold: z.boolean(),
  italic: z.boolean(),
  paths: z.array(z.string()),
  points: z.array(z.array(num)),
  data: z.array(z.tuple([z.string(), num, z.string()])),
  shape: z.enum(["Circle", "Square", "Triangle", "Star"]),
  morph: z.enum(["None", "Circle", "Square", "Triangle", "Star"]),
  style: z.enum(["Karaoke", "Pop", "Editorial"]),
  times: z.array(seconds),
  file: z.union([key, z.literal("")]),
  gain: num.min(0).max(2),
  pan: num.min(-1).max(1),
  mute: z.boolean(),
  solo: z.boolean(),
  fade: seconds,
  keying: z.boolean(),
  keyColor: hex,
  sensitivity: num,
  smooth: num,
  spill: num,
  exposure: num,
  saturation: num,
  contrast: num,
  warmth: num,
  filter: z.enum(["Natural", "Noir", "Warm", "Documentary", "Halftone"]),
});
export type Clip = z.infer<typeof clip>;
export const project = z.strictObject({
  id: z.uuid(),
  name: z.string().min(1),
  modified: z.iso.datetime(),
  ratio: z.enum(["16:9", "9:16", "1:1"]),
  resolution: z.enum(["720p", "1080p", "4K"]),
  fps: z.union([z.literal(24), z.literal(30), z.literal(60)]),
  bg: hex,
  grain: z.boolean(),
  clips: z.array(clip),
  camera: z.array(camera),
  assets: z.array(asset),
});
export type Project = z.infer<typeof project>;
export const uid = () => crypto.randomUUID();
export const clamp = (n: number, min = 0, max = 1) =>
  Math.min(max, Math.max(min, n));
export function dims(p: Project, short = 675) {
  const long = Math.round((short * 16) / 9);
  return p.ratio === "16:9"
    ? [long, short]
    : p.ratio === "9:16"
      ? [short, long]
      : [short, short];
}
export const duration = (p: Project) =>
  Math.max(
    1,
    ...p.clips.map((c) => c.start + c.duration),
    ...p.camera.map((c) => c.time),
  );
export const tc = (n: number, fps = 30) =>
  [Math.floor(n / 60), Math.floor(n) % 60, Math.floor(n * fps + 0.0001) % fps]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
export function layer(kind: Clip["kind"], more: Partial<Clip> = {}): Clip {
  return {
    id: uid(),
    kind,
    name: kind,
    text: kind,
    x: 600,
    y: 337.5,
    w: 230,
    h: 230,
    angle: 0,
    alpha: 1,
    color: "#192b42",
    start: 0,
    duration: 6,
    enter: 0.75,
    exit: 0,
    offset: 0,
    intro: "Fade",
    motion: "Still",
    dx: 140,
    dy: 90,
    bend: 160,
    orient: false,
    hand: "None",
    paper: false,
    hidden: false,
    font: "Helvetica Neue",
    size: 60,
    bold: false,
    italic: false,
    paths: [],
    points: [],
    data: [
      ["North", 42, "Launch"],
      ["South", 78, "Growth"],
      ["East", 57, "Scale"],
      ["West", 94, "Next"],
    ],
    shape: "Circle",
    morph: "None",
    style: "Karaoke",
    times: [],
    file: "",
    gain: 1,
    pan: 0,
    mute: false,
    solo: false,
    fade: 0,
    keying: false,
    keyColor: "#00ff00",
    sensitivity: 0.21,
    smooth: 0.08,
    spill: 0.5,
    exposure: 0,
    saturation: 1,
    contrast: 1,
    warmth: 0,
    filter: "Natural",
    ...more,
  };
}
export function blank(): Project {
  return {
    id: uid(),
    name: "Untitled project",
    modified: new Date().toISOString(),
    ratio: "16:9",
    resolution: "1080p",
    fps: 30,
    bg: "#f7f4ec",
    grain: true,
    clips: [],
    camera: [],
    assets: [],
  };
}
export const keyframe = (time = 0): Camera => ({
  id: uid(),
  time,
  x: 0,
  y: 0,
  zoom: 1,
  angle: 0,
  blur: 0,
  ease: "Smooth",
});
export function starter(i = 0): Project {
  const p = blank();
  if (i === 0) {
    p.name = "The Moon · A Field Guide";
    p.clips = [
      layer("Orbit", {
        name: "Orbital path",
        x: 858,
        y: 336,
        w: 604,
        h: 584,
        enter: 0,
        duration: 12,
      }),
      layer("Moon", {
        name: "Lunar surface",
        x: 858,
        y: 336,
        w: 410,
        h: 410,
        intro: "Pop",
        duration: 12,
        enter: 1.1,
      }),
      layer("Text", {
        name: "Chapter",
        text: "01     /     A S T R O N O M Y",
        size: 19,
        bold: true,
        x: 244,
        y: 206,
        w: 290,
        h: 44,
        color: "#b85425",
        start: 0.3,
        duration: 11.7,
        intro: "Sweep",
      }),
      layer("Text", {
        name: "Title",
        text: "The Moon",
        font: "Baskerville",
        size: 108,
        x: 322,
        y: 318,
        w: 502,
        h: 128,
        start: 0.65,
        duration: 11.35,
        intro: "Rise",
        enter: 0.85,
      }),
      layer("Text", {
        name: "Subtitle",
        text: "A field guide to our nearest neighbor",
        font: "Baskerville",
        italic: true,
        size: 29,
        x: 307,
        y: 420,
        w: 458,
        h: 56,
        start: 1.25,
        duration: 10.75,
        intro: "Fade",
        enter: 1.1,
      }),
    ];
    p.camera = [
      keyframe(),
      keyframe(3),
      { ...keyframe(9), zoom: 1.46, x: 190, y: -8 },
      keyframe(12),
    ];
  } else if (i === 1) {
    p.name = "Growth by quarter";
    p.bg = "#14243a";
    p.grain = false;
    p.clips = [
      layer("Bars", {
        name: "Revenue",
        w: 860,
        h: 345,
        y: 390,
        color: "#59b9fb",
        enter: 2,
        data: [
          ["Q1", 24, ""],
          ["Q2", 56, ""],
          ["Q3", 70, ""],
          ["Q4", 96, ""],
        ],
      }),
      layer("Text", {
        text: "Growth by quarter",
        size: 67,
        bold: true,
        color: "#ffffff",
        w: 850,
        h: 110,
        y: 109,
        enter: 0,
      }),
    ];
  } else if (i === 2) {
    p.name = "Make it move";
    p.ratio = "9:16";
    p.bg = "#f6b446";
    p.clips = [
      layer("Shape", {
        shape: "Star",
        morph: "Circle",
        w: 420,
        h: 420,
        x: 337,
        y: 418,
        enter: 4,
        intro: "None",
      }),
      layer("Text", {
        text: "MAKE IT\nMOVE.",
        size: 109,
        bold: true,
        x: 337,
        y: 823,
        w: 570,
        h: 280,
        intro: "Pop",
      }),
      layer("Caption", {
        text: "One step at a time",
        color: "#ffc134",
        x: 337,
        y: 1060,
        w: 565,
        h: 85,
        size: 45,
        enter: 0,
      }),
    ];
  } else {
    p.name = "The big idea";
    p.bg = "#f1f6f2";
    p.clips = [
      layer("Vector", {
        name: "Light bulb",
        size: 1.3,
        x: 600,
        y: 266,
        w: 325,
        h: 325,
        paths: [
          "M9 18h6 M10 22h4 M9 16C9 13 5 13 5 9a7 7 0 1 1 14 0C19 13 15 13 15 16Z",
          "M12 16V11L9 8 M12 11L15 8",
        ],
        hand: "Hand",
        intro: "Draw",
        enter: 2,
      }),
      layer("Text", {
        text: "The big idea",
        font: "Avenir Next",
        size: 89,
        w: 780,
        h: 120,
        y: 520,
        bold: true,
        start: 1,
        intro: "Rise",
        color: "#146651",
      }),
    ];
  }
  return p;
}
export function cameraAt(frames: Camera[], t: number) {
  const keys = [...frames].sort((a, b) => a.time - b.time);
  if (!keys.length) return { x: 0, y: 0, zoom: 1, angle: 0, blur: 0 };
  const b = keys.find((k) => k.time > t) ?? keys[keys.length - 1],
    a = keys.filter((k) => k.time <= t).pop() ?? b;
  const v = a.time === b.time ? 0 : clamp((t - a.time) / (b.time - a.time)),
    u = a.ease === "Linear" ? v : a.ease === "Hold" ? 0 : v * v * (3 - 2 * v);
  const lerp = (x: number, y: number) => x + (y - x) * u;
  return {
    x: lerp(a.x, b.x),
    y: lerp(a.y, b.y),
    zoom: lerp(a.zoom, b.zoom),
    angle: lerp(a.angle, b.angle),
    blur: lerp(a.blur, b.blur),
  };
}
export function evaluateSceneAt(p: Project, t: number) {
  const camera = cameraAt(p.camera, t);
  const layers = p.clips
    .filter(
      (c) =>
        !c.hidden &&
        c.kind !== "Audio" &&
        c.start <= t &&
        t < c.start + c.duration,
    )
    .map((c) => {
      const elapsed = t - c.start,
        u = elapsed / c.duration,
        progress = c.enter ? clamp(elapsed / c.enter) : 1,
        exit = c.exit ? clamp((c.duration - elapsed) / c.exit) : 1;
      const ease = 1 - (1 - progress) ** 3,
        theta = u * 2 * Math.PI;
      let { x, y, angle } = c;
      if (c.motion === "Orbit") {
        x += c.dx * (Math.cos(theta) - 1);
        y += c.dy * Math.sin(theta);
        if (c.orient)
          angle +=
            (Math.atan2(c.dy * Math.cos(theta), -c.dx * Math.sin(theta)) *
              180) /
            Math.PI;
      }
      if (c.motion === "Curve" || c.motion === "Drift") {
        const h = c.motion === "Curve" ? c.bend : 0;
        x += c.dx * u;
        y += c.dy * u - 3 * h * u * (1 - u);
        if (c.orient)
          angle +=
            (Math.atan2(c.dy - 3 * h * (1 - 2 * u), c.dx) * 180) / Math.PI;
      }
      if (c.intro === "Rise") y += 55 * (1 - ease);
      const alpha =
        c.alpha * exit * (["Rise", "Fade", "Pop"].includes(c.intro) ? ease : 1);
      const scale =
        c.intro === "Pop"
          ? 1 + 2.7 * (progress - 1) ** 3 + 1.7 * (progress - 1) ** 2
          : 1;
      return { ...c, x, y, alpha, angle, scale, elapsed, u, progress };
    });
  return { camera, layers };
}
export type Layer = ReturnType<typeof evaluateSceneAt>["layers"][number];
export function split(c: Clip, t: number): Clip[] {
  const at = t - c.start;
  if (at < 0.05 || c.duration - at < 0.05) return [c];
  return [
    { ...c, duration: at, exit: 0 },
    {
      ...c,
      id: uid(),
      start: t,
      duration: c.duration - at,
      enter: 0,
      offset: c.offset + at,
    },
  ];
}
