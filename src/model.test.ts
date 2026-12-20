import { describe, expect, it } from "vitest";
import {
  cameraAt,
  layer,
  starter,
  project,
  evaluateSceneAt,
  dims,
  split,
  duration,
  keyframe,
} from "./model";
describe("project integrity", () => {
  it("all starter projects survive a strict JSON round trip", () => {
    for (let i = 0; i < 4; i++) {
      const p = starter(i);
      expect(project.parse(JSON.parse(JSON.stringify(p)))).toEqual(p);
    }
  });
  it("rejects invalid timing and untrusted asset paths", () => {
    const p = starter();
    p.clips.push(layer("Video", { file: "../../movie.mp4" }));
    expect(project.safeParse(p).success).toBe(false);
    p.clips = [layer("Text", { duration: -1 })];
    expect(project.safeParse(p).success).toBe(false);
  });
  it("uses the correct short edge for portrait and square 4K", () => {
    expect(dims(starter(2), 2160)).toEqual([2160, 3840]);
    expect(dims({ ...starter(), ratio: "1:1" }, 2160)).toEqual([2160, 2160]);
  });
  it("splits source media without losing its trim offset", () => {
    const clip = layer("Audio", { start: 3, duration: 7, offset: 4 });
    const [a, b] = split(clip, 6);
    expect(a.duration).toBe(3);
    expect(b.offset).toBe(7);
    expect(b.start + b.duration).toBe(10);
    expect(split(clip, 12)).toEqual([clip]);
  });
});
describe("frame evaluation", () => {
  it("interpolates independent of key insertion order", () => {
    const a = keyframe(1),
      b = { ...keyframe(5), x: 320, zoom: 3 };
    expect(cameraAt([b, a], 3)).toMatchObject({ zoom: 2, x: 160 });
    expect(cameraAt([{ ...a, ease: "Hold" }, b], 4).zoom).toBe(1);
  });
  it("applies entrance, hold, exit and excludes end", () => {
    const p = starter();
    p.camera = [];
    p.clips = [layer("Text", { enter: 2, exit: 1, duration: 4 })];
    const alpha = (t: number) => evaluateSceneAt(p, t).layers[0]?.alpha;
    expect(alpha(0)).toBe(0);
    expect(alpha(2.5)).toBe(1);
    expect(alpha(3.5)).toBe(0.5);
    expect(alpha(4)).toBeUndefined();
  });
  it("reproduces chart and morph progress after seeking backwards", () => {
    for (const i of [1, 2]) {
      const p = starter(i),
        frame = evaluateSceneAt(p, 1);
      evaluateSceneAt(p, duration(p));
      expect(evaluateSceneAt(p, 1)).toEqual(frame);
      expect(frame.layers[0].progress).toBe(i === 1 ? 0.5 : 0.25);
    }
  });
});
