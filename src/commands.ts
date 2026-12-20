import { z } from "zod";
import {
  camera,
  clip,
  kinds,
  project,
  dims,
  layer,
  keyframe,
  uid,
  split,
  type Project,
  type Clip,
} from "./model.ts";
const id = z.uuid(),
  t = z.number().min(0).max(86400),
  optionalTime = t.optional();
const settings = project
  .omit({ id: true, modified: true, clips: true, camera: true, assets: true })
  .partial();
const renderSettings = settings.pick({ resolution: true, fps: true });
const cameraFields = camera.omit({ id: true }).partial();
const clipFields = clip.omit({ id: true, kind: true }).partial();
const edits = {
  add_clip: z.strictObject({
    kind: z.enum(kinds),
    values: clipFields.optional(),
  }),
  update_clip: z.strictObject({ id, values: clipFields }),
  remove_clip: z.strictObject({ id }),
  split_clip: z.strictObject({ id, time: t }),
  duplicate_clip: z.strictObject({ id, start: optionalTime }),
  move_clip: z.strictObject({ id, index: z.number().int().min(0) }),
  add_camera: z.strictObject({ time: t, values: cameraFields.optional() }),
  update_camera: z.strictObject({ id, values: cameraFields }),
  remove_camera: z.strictObject({ id }),
  auto_pan: z.strictObject({ id }),
  project_update: z.strictObject({ values: settings }),
};
export type Edit = keyof typeof edits;
const guard = {
  projectId: id.optional(),
  ifModified: z.iso.datetime().optional(),
};
export const editNames = Object.keys(edits) as Edit[];
const path = z
  .string()
  .startsWith("/")
  .describe("Absolute local path. Output must be a new file.");
const empty = z.strictObject({});
export const languageCodes = [
  "auto",
  "ar",
  "de",
  "el",
  "en",
  "es",
  "fr",
  "it",
  "ja",
  "ko",
  "nl",
  "pl",
  "pt",
  "vi",
  "zh",
] as const;
export const commands: Record<string, [string, z.ZodObject]> = {
  state: [
    "Read live project, canvas dimensions, duration, transport, selection and job status. Set compact to omit project data.",
    z.strictObject({ compact: z.boolean().optional() }),
  ],
  projects: ["List local project IDs and last modification times.", empty],
  new_project: [
    "Create and activate a new blank project or starter.",
    z.strictObject({
      template: z.enum(["blank", "moon", "growth", "short", "idea"]).optional(),
      settings: settings.optional(),
    }),
  ],
  open_project: ["Open a saved project in the editor.", z.strictObject({ id })],
  save: ["Flush the active project to local storage.", empty],
  project_update: [
    "Set project name, format, background or paper texture.",
    edits.project_update.extend(guard),
  ],
  add_clip: [
    "Create a layer, including sketches, charts, morphs and timed captions. Times are seconds. Use import_media for new files.",
    edits.add_clip.extend(guard),
  ],
  update_clip: [
    "Edit any layer parameters, including timing, motion, grades, chroma key, typography and audio mix.",
    edits.update_clip.extend(guard),
  ],
  duplicate_clip: [
    "Copy a clip, defaulting to the end of the source.",
    edits.duplicate_clip.extend(guard),
  ],
  split_clip: [
    "Split a clip at an absolute timeline time.",
    edits.split_clip.extend(guard),
  ],
  move_clip: [
    "Reorder a layer. Index 0 is the back of the stack.",
    edits.move_clip.extend(guard),
  ],
  remove_clip: [
    "Remove a layer. Undo restores it.",
    edits.remove_clip.extend(guard),
  ],
  add_camera: [
    "Add a camera keyframe at a timeline time.",
    edits.add_camera.extend(guard),
  ],
  update_camera: [
    "Change position, zoom, blur, easing, rotation or time.",
    edits.update_camera.extend(guard),
  ],
  remove_camera: [
    "Remove a camera keyframe.",
    edits.remove_camera.extend(guard),
  ],
  auto_pan: [
    "Replace all camera positions with a pan across the specified Milestones clip.",
    edits.auto_pan.extend(guard),
  ],
  batch: [
    "Apply multiple edits atomically as one undo step. Each entry holds a command name and its arguments.",
    z.strictObject({
      ...guard,
      edits: z
        .array(
          z.strictObject({
            name: z.enum(editNames),
            args: z.record(z.string(), z.unknown()),
          }),
        )
        .min(1)
        .max(500),
    }),
  ],
  undo: ["Undo the last editor change.", empty],
  redo: ["Redo the last undone change.", empty],
  props: [
    "Search local vectors. Returns names and drawable paths.",
    z.strictObject({
      query: z.string().optional(),
      offset: z.number().int().min(0).optional(),
    }),
  ],
  add_prop: [
    "Insert an exact vector name from props.",
    z.strictObject({ name: z.string().min(1), start: optionalTime, ...guard }),
  ],
  effects: ["List bundled sounds and durations.", empty],
  add_effect: [
    "Insert a sound by its listed name.",
    z.strictObject({ name: z.string(), start: optionalTime, ...guard }),
  ],
  import_media: [
    "Copy and insert a local image, video or audio clip, or register a font.",
    z.strictObject({ path, start: optionalTime, ...guard }),
  ],
  backup: [
    "Save a portable .vboard ZIP containing the project and all assets.",
    z.strictObject({ path, ...guard }),
  ],
  restore: [
    "Restore a local .vboard as a new project.",
    z.strictObject({ path }),
  ],
  export: [
    "Render the active project as H.264 .mp4. Wait for completion.",
    renderSettings.extend({ path, ...guard }),
  ],
  frame: [
    "Render an exact PNG still, with camera and captions, to inspect composition.",
    z.strictObject({ path, time: optionalTime, ...guard }),
  ],
  engines: ["Check installed local speech engines.", empty],
  install_cohere: [
    "Download the optional Python runtime, libraries and Cohere Nano weights once.",
    empty,
  ],
  transcribe: [
    "Transcribe a local audio or video clip to editable captions. Cohere supports language and mode.",
    z.strictObject({
      id,
      engine: z.enum(["whisper", "cohere"]).optional(),
      language: z.enum(languageCodes).optional(),
      mode: z.enum(["clean", "verbatim"]).optional(),
      ...guard,
    }),
  ],
  record: [
    "Start or stop a visible microphone recording with the user’s consent. Stop inserts the recording.",
    z.strictObject({ action: z.enum(["start", "stop"]) }),
  ],
  transport: [
    "Set time and playback state. Time alone pauses the editor.",
    z.strictObject({ time: optionalTime, playing: z.boolean().optional() }),
  ],
  workspace: [
    "Change studio, selection, zoom, preview and drawing mode. Empty selection clears it.",
    z.strictObject({
      tab: z
        .enum(["Board", "Graphics", "Media", "Camera", "Captions", "Audio"])
        .optional(),
      selection: z.union([id, z.literal("")]).optional(),
      preview: z.boolean().optional(),
      pen: z.boolean().optional(),
      zoom: z.number().min(0.25).max(3).optional(),
    }),
  ],
  cancel: ["Request cancellation of a running export or transcription.", empty],
};
export function toolList() {
  return Object.entries(commands).map(([name, [description, s]]) => ({
    name,
    description,
    inputSchema: z.toJSONSchema(s, { target: "draft-7" }),
  }));
}
export function change(p: Project, name: Edit, input: unknown) {
  const a = edits[name].parse(input) as {
    id?: string;
    kind: Clip["kind"];
    values?: Partial<Clip>;
    time: number;
    start?: number;
    index: number;
  };
  const [w, h] = dims(p);
  const clips = p.clips.slice();
  let keys = p.camera.slice();
  const index = clips.findIndex((c) => c.id === a.id),
    c = clips[index],
    k = keys.findIndex((v) => v.id === a.id);
  if (a.id && (name.endsWith("camera") ? k < 0 : index < 0))
    throw Error("Unknown layer or camera key");
  let selected = a.id;
  switch (name) {
    case "project_update":
      return { project: project.parse({ ...p, ...a.values }), selected };
    case "add_clip": {
      const text = ["Text", "Counter", "Caption"].includes(a.kind);
      const v = layer(a.kind, {
        x: w / 2,
        y: a.kind === "Caption" ? h * 0.85 : h / 2,
        ...(text ? { w: w * 0.84, h: 90 } : {}),
        ...(a.kind === "Vector" ? { size: 1.35, intro: "Draw" } : {}),
        ...(a.kind === "Sketch" ? { size: 7, intro: "Draw" } : {}),
        ...(a.kind === "Caption" ? { enter: 0, color: "#ffc346" } : {}),
        ...a.values,
      });
      clips.push(v);
      selected = v.id;
      break;
    }
    case "update_clip":
      clips[index] = {
        ...c,
        ...(a.values?.text !== undefined ? { times: [] } : {}),
        ...a.values,
      };
      break;
    case "remove_clip":
      clips.splice(index, 1);
      selected = undefined;
      break;
    case "duplicate_clip":
      selected = uid();
      clips.push({
        ...c,
        id: selected,
        start: a.start ?? c.start + c.duration,
      });
      break;
    case "split_clip": {
      const parts = split(c, a.time);
      if (parts.length !== 2) throw Error("Split inside the clip");
      clips.splice(index, 1, ...parts);
      selected = parts[1].id;
      break;
    }
    case "move_clip":
      if (a.index >= clips.length) throw Error("Invalid layer index");
      clips.splice(index, 1);
      clips.splice(a.index, 0, c);
      break;
    case "add_camera": {
      const key = {
        ...keyframe(a.time),
        ...cameraFields.parse(a.values ?? {}),
        time: a.time,
      };
      keys.push(key);
      selected = key.id;
      break;
    }
    case "remove_camera":
      keys.splice(k, 1);
      selected = undefined;
      break;
    case "update_camera":
      keys[k] = { ...keys[k], ...cameraFields.parse(a.values) };
      break;
    case "auto_pan":
      if (c.kind !== "Milestones" || !c.data.length)
        throw Error("Select a milestone timeline");
      keys = c.data.map((_, i) => ({
        ...keyframe(c.start + (i * c.duration) / c.data.length),
        zoom: 1.7,
        x: c.x - w / 2 + c.w * ((i + 0.5) / c.data.length - 0.5),
        y: c.y - h / 2,
      }));
      break;
  }
  const v = clips.find((c) => c.id === selected);
  if (v) {
    if (
      ["Audio", "Image", "Video"].includes(v.kind) &&
      !p.assets.some((a) => a.key === v.file && a.kind === v.kind.toLowerCase())
    )
      throw Error("Use a matching imported asset key");
    if (
      v.kind === "Sketch" &&
      v.points.some((point) => point.length < 2 || point.length > 3)
    )
      throw Error("Each point needs x, y and optional pressure");
    if (v.kind === "Vector" && !v.paths.length)
      throw Error("Pass SVG paths or use add_prop");
  }
  return { project: project.parse({ ...p, clips, camera: keys }), selected };
}
