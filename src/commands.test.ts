import { describe, expect, it } from "vitest";
import { change, commands, toolList } from "./commands";
import { kinds, starter, uid, type Asset } from "./model";

describe("live editor commands", () => {
  it("exposes strict object schemas for each tool", () => {
    expect(toolList().map((t) => t.name)).toEqual(Object.keys(commands));
    for (const t of toolList()) {
      expect(t.inputSchema).toMatchObject({
        type: "object",
        additionalProperties: false,
      });
    }
  });
  it.each(kinds)("creates and edits a %s layer", (kind) => {
    const p = starter();
    const media = ["Video", "Image", "Audio"].includes(kind);
    const key = uid() + ".mp4";
    if (media)
      p.assets.push({
        key,
        name: "demo",
        kind: kind.toLowerCase() as Asset["kind"],
        length: 5,
        sound: true,
      });
    const values = media
      ? { file: key }
      : kind === "Sketch"
        ? {
            points: [
              [0, 0, 1],
              [15, 14, 0.5],
            ],
          }
        : kind === "Vector"
          ? { paths: ["M1 1L4 5"] }
          : kind === "Shape"
            ? { shape: "Triangle", morph: "Star" }
            : {};
    const { project, selected } = change(p, "add_clip", { kind, values });
    expect(project.clips.at(-1)).toMatchObject({
      id: selected,
      kind,
      ...values,
    });
    const updated = change(project, "update_clip", {
      id: selected,
      values: { x: 812, alpha: 0.8, duration: 4 },
    });
    expect(updated.project.clips.at(-1)).toMatchObject({
      x: 812,
      alpha: 0.8,
      duration: 4,
    });
    expect(p.clips).toHaveLength(project.clips.length - 1);
  });
  it("checks references and geometry before committing", () => {
    const p = starter(),
      before = structuredClone(p);
    expect(() =>
      change(p, "add_clip", {
        kind: "Video",
        values: { file: uid() + ".mp4" },
      }),
    ).toThrow();
    expect(() =>
      change(p, "add_clip", { kind: "Sketch", values: { points: [[1]] } }),
    ).toThrow();
    expect(() => change(p, "remove_camera", { id: uid() })).toThrow();
    expect(() =>
      change(p, "project_update", { values: { id: uid() } }),
    ).toThrow();
    expect(p).toEqual(before);
  });
  it("validates guards and limits batch operations to edits", () => {
    const batch = commands.batch[1];
    const edits = [{ name: "add_camera", args: { time: 2 } }];
    expect(batch.safeParse({ edits, ifModified: "yesterday" }).success).toBe(
      false,
    );
    expect(
      batch.safeParse({
        edits,
        projectId: uid(),
        ifModified: new Date().toISOString(),
      }).success,
    ).toBe(true);
    expect(
      batch.safeParse({ edits: [...edits, { name: "export", args: {} }] })
        .success,
    ).toBe(false);
  });
});
