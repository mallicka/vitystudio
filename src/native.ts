import { invoke } from "@tauri-apps/api/core";
import {
  asset,
  project,
  clamp,
  evaluateSceneAt,
  dims,
  duration,
  type Project,
  type Clip,
} from "./model";
import { render, type Sources } from "./render";
import { z } from "zod";
export const boot = z.object({
  base: z.string().url(),
  effects: z.array(asset),
  projects: z.array(z.unknown()),
});
export let base = "";
export function init(url: string) {
  base = url;
}
export const save = (p: Project) =>
  invoke("save", { project: project.parse(p) });
type Node = {
  src: MediaElementAudioSourceNode;
  gain: GainNode;
  pan: StereoPannerNode;
};
let ctx: AudioContext | undefined,
  meters: AnalyserNode[] = [];
const nodes = new Map<string, Node>();
export const sources: Sources = new Map();
export function enableAudio() {
  if (!ctx) {
    ctx = new AudioContext();
    const split = ctx.createChannelSplitter(2);
    meters = [0, 1].map((i) => {
      const m = ctx!.createAnalyser();
      m.fftSize = 1024;
      split.connect(m, i);
      return m;
    });
    const master = ctx.createGain();
    master.connect(split);
    master.connect(ctx.destination);
    output = master;
  }
  void ctx.resume();
}
let output: GainNode;
const buffer = new Float32Array(1024);
export function levels() {
  return meters.map((m) => {
    m.getFloatTimeDomainData(buffer);
    let peak = 0;
    for (const v of buffer) peak = Math.max(peak, Math.abs(v));
    return peak;
  });
}
export const sound = (p: Project, c: Clip) =>
  p.assets.some((a) => a.key === c.file && a.sound);
const audible = (p: Project, c: Clip) =>
  sound(p, c) &&
  !c.hidden &&
  !c.mute &&
  (c.solo || !p.clips.some((a) => a.solo && !a.hidden));
export function loadMedia(
  p: Project,
  refresh: () => void,
  fail: (s: string) => void,
) {
  for (const [id, el] of sources)
    if (!p.clips.some((c) => c.id === id)) {
      if (el instanceof HTMLMediaElement) {
        el.pause();
        el.removeAttribute("src");
        el.load();
      }
      nodes.get(id)?.src.disconnect();
      nodes.delete(id);
      sources.delete(id);
    }
  for (const c of p.clips)
    if (c.file && !sources.has(c.id)) {
      const el =
        c.kind === "Image"
          ? new Image()
          : document.createElement(c.kind === "Video" ? "video" : "audio");
      el.crossOrigin = "anonymous";
      if (el instanceof HTMLMediaElement) {
        el.preload = "auto";
        el.onseeked = refresh;
        el.onloadeddata = refresh;
        if (el instanceof HTMLVideoElement) el.playsInline = true;
      } else el.onload = refresh;
      el.onerror = () =>
        fail("Cannot preview " + c.name + ". Try H.264 MP4, JPEG, PNG or WAV.");
      sources.set(c.id, el);
      el.src = base + c.file;
    }
  for (const a of p.assets)
    if (a.kind === "font" && !fonts.has(a.key)) {
      fonts.add(a.key);
      const f = new FontFace(a.key, 'url("' + base + a.key + '")');
      f.load()
        .then(() => {
          document.fonts.add(f);
          refresh();
        })
        .catch(() => fail("Cannot load " + a.name));
    }
}
const fonts = new Set<string>();
export function sync(p: Project, t: number, playing: boolean) {
  for (const c of p.clips) {
    const el = sources.get(c.id);
    if (!(el instanceof HTMLMediaElement)) continue;
    const dt = t - c.start,
      active = dt >= 0 && dt < c.duration && !c.hidden;
    if (!active) {
      el.pause();
      continue;
    }
    if (ctx && !nodes.has(c.id) && sound(p, c)) {
      const src = ctx.createMediaElementSource(el),
        gain = ctx.createGain(),
        pan = ctx.createStereoPanner();
      src.connect(gain).connect(pan).connect(output);
      nodes.set(c.id, { src, gain, pan });
    }
    const node = nodes.get(c.id);
    if (node) {
      node.gain.gain.value = audible(p, c)
        ? c.gain *
          (c.fade
            ? clamp(
                Math.min(dt, c.duration - dt) /
                  Math.min(c.fade, c.duration / 2),
              )
            : 1)
        : 0;
      node.pan.pan.value = c.pan;
    }
    el.muted = !audible(p, c);
    if (
      el.readyState >= 1 &&
      Math.abs(el.currentTime - dt - c.offset) > (playing ? 0.15 : 0.012)
    )
      el.currentTime = dt + c.offset;
    if (!playing) el.pause();
    else if (el.paused && !el.ended) void el.play().catch(() => {});
  }
}
function wait(el: HTMLMediaElement, event: string) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => done(false), 10000);
    function ok() {
      done(true);
    }
    function bad() {
      done(false);
    }
    function done(success: boolean) {
      clearTimeout(timer);
      el.removeEventListener(event, ok);
      el.removeEventListener("error", bad);
      if (success) resolve();
      else reject(Error("Cannot read the selected media frame"));
    }
    el.addEventListener(event, ok);
    el.addEventListener("error", bad);
  });
}
export async function movie(
  p: Project,
  signal: AbortSignal,
  update: (f: number, n: number) => void,
  ticket?: string,
) {
  const [width, height] = dims(
    p,
    { "720p": 720, "1080p": 1080, "4K": 2160 }[p.resolution],
  );
  const sounds = p.clips
    .filter((c) => audible(p, c))
    .map(({ file, start, offset, duration, gain, pan, fade }) => ({
      file,
      start,
      offset,
      duration,
      gain,
      pan,
      fade,
    }));
  const n = Math.ceil(duration(p) * p.fps);
  const ok = await invoke("begin", {
    name: p.name,
    ticket,
    width,
    height,
    fps: p.fps,
    frames: n,
    sounds,
  });
  if (!ok) return;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext("2d", { willReadFrequently: true })!;
    await document.fonts.ready;
    for (let i = 0; i < n; i++) {
      signal.throwIfAborted();
      const t = i / p.fps;
      await prepare(p, t);
      render(canvas, p, t, sources);
      const res = await fetch(base + "frame", {
        method: "POST",
        body: g.getImageData(0, 0, width, height).data.buffer,
        signal,
      });
      if (!res.ok)
        throw Error(
          (await res.text()) ||
            "Video encoder stopped. Check media and available space.",
        );
      update(i + 1, n);
    }
    return await invoke<string>("finish");
  } catch (e) {
    await invoke("cancel");
    throw e;
  }
}

async function prepare(p: Project, t: number) {
  for (const c of evaluateSceneAt(p, t).layers) {
    const el = sources.get(c.id);
    if (el instanceof HTMLImageElement && !el.naturalWidth) await el.decode();
    if (el instanceof HTMLVideoElement) {
      if (el.error) throw Error("Cannot decode " + c.name);
      if (el.readyState < 2) await wait(el, "loadeddata");
      const at = Math.min(el.duration - 0.001, c.elapsed + c.offset);
      if (Math.abs(at - el.currentTime) > 0.0001 || el.seeking) {
        const done = wait(el, "seeked");
        el.currentTime = at;
        await done;
      }
    }
  }
}
export async function snapshot(p: Project, t: number, ticket: string) {
  const cv = document.createElement("canvas");
  const [w, h] = dims(
    p,
    { "720p": 720, "1080p": 1080, "4K": 2160 }[p.resolution],
  );
  cv.width = w;
  cv.height = h;
  await prepare(p, t);
  await document.fonts.ready;
  render(cv, p, t, sources);
  const blob = await new Promise<Blob | null>((resolve) => cv.toBlob(resolve));
  if (!blob) throw Error("PNG rendering failed");
  await invoke("agent_frame", await blob.arrayBuffer(), {
    headers: { "x-vity-ticket": ticket },
  });
  return { width: w, height: h };
}
