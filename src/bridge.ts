import { useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { commands, change, editNames, type Edit } from "./commands";
import { asset, project, starter, duration, type Project } from "./model";
import type { useEditor } from "./store";
import * as native from "./native";
type Editor = ReturnType<typeof useEditor>;
type Request = { ticket: string; name: string; args: Record<string, unknown> };
const summary = (p: Project) => ({
  id: p.id,
  name: p.name,
  modified: p.modified,
  duration: duration(p),
  layers: p.clips.length,
});
async function execute(s: Editor, req: Request) {
  const { ticket, name } = req;
  if (!Object.hasOwn(commands, name)) throw Error("Unknown command");
  const [, schema] = commands[name];
  // Schemas are the same strict Zod objects used to emit the MCP tool definitions.
  const a = schema.parse(req.args) as Record<string, any>;
  if (
    (a.projectId && a.projectId !== s.p.id) ||
    (a.ifModified && a.ifModified !== s.p.modified)
  )
    throw Error("Project changed. Read state before editing.");
  const { p } = s;
  if (s.modal && !["state", "cancel", "engines"].includes(name))
    throw Error("Close the open editor dialog first");
  if (s.recording && !["record", "state", "engines"].includes(name))
    throw Error("Stop recording before editing");
  if (editNames.includes(name as Edit) || name === "batch") {
    const list: { name: Edit; args: unknown }[] =
      name === "batch" ? a.edits : [{ name: name as Edit, args: req.args }];
    let next = p;
    const ids: (string | null)[] = [];
    for (const op of list) {
      const values = { ...(op.args as object) } as Record<string, unknown>;
      delete values.projectId;
      delete values.ifModified;
      const result = change(next, op.name, values);
      next = result.project;
      ids.push(result.selected ?? null);
    }
    flushSync(() => {
      s.play(false);
      s.edit(next);
      s.select(ids.at(-1) ?? "");
    });
    return { ids };
  }
  const catalog = async (q: string, offset = 0) =>
    (await invoke<[string, string][]>("catalog", { q, offset })).map(
      ([name, raw]) => ({ name, paths: JSON.parse(raw) }),
    );
  switch (name) {
    case "state":
      return {
        active: summary(p),
        project: a.compact ? undefined : p,
        time: s.time,
        playing: s.playing,
        tab: s.tab,
        selection: s.sel,
        preview: s.preview,
        pen: s.pen,
        zoom: s.zoom,
        recording: s.recording,
        levels: s.recording ? s.levels.current : native.levels(),
        width: s.w,
        height: s.h,
        installing: s.installing,
        export: s.progress,
        transcription: s.speech,
        canUndo: s.canUndo,
        canRedo: s.canRedo,
      };
    case "projects":
      return s.recent.map(summary);
    case "new_project": {
      const i = ["moon", "growth", "short", "idea"].indexOf(a.template);
      const next = project.parse({
        ...(i < 0 ? s.blank() : starter(i)),
        ...a.settings,
      });
      flushSync(() => s.open(next));
      return summary(next);
    }
    case "open_project": {
      const next = s.recent.find((x) => x.id === a.id);
      if (!next) throw Error("Project not found");
      flushSync(() => s.open(next));
      return summary(next);
    }
    case "save":
      await native.save(p);
      return summary(p);
    case "undo":
    case "redo":
      if (name === "undo" ? !s.canUndo : !s.canRedo)
        throw Error("No history in this direction");
      flushSync(() => s.action(name));
      break;
    case "engines":
      return invoke("engines");
    case "install_cohere":
      await s.install();
      return invoke("engines");
    case "cancel":
      if (s.job.current) s.job.current.abort();
      else if (s.speech >= 0) await invoke("cancel_speech");
      else throw Error("No cancelable operation");
      return { requested: true };
    case "transcribe": {
      const source = p.clips.find((c) => c.id === a.id && native.sound(p, c));
      if (!source) throw Error("Select a clip with audio");
      if ((a.engine ?? "whisper") === "whisper" && (a.language || a.mode))
        throw Error("Language and transcript mode apply to Cohere");
      return await s.transcribe(
        source,
        a.engine ?? "whisper",
        a.language ?? "auto",
        a.mode ?? "clean",
      );
    }
    case "record":
      if ((a.action === "start") === s.recording)
        throw Error("Recorder is already in the requested state");
      await s.record();
      break;
    case "transport":
      flushSync(() => {
        if (a.time !== undefined) s.seek(a.time);
        if (a.playing !== undefined) {
          if (a.playing) native.enableAudio();
          s.play(a.playing);
        }
      });
      break;
    case "workspace": {
      if (
        a.selection &&
        ![...p.clips, ...p.camera].some((k) => k.id === a.selection)
      )
        throw Error("Unknown selection");
      flushSync(() => {
        if (a.tab) s.switchTab(a.tab);
        if (a.selection !== undefined) s.select(a.selection);
        if (a.preview !== undefined) s.previewing(a.preview);
        if (a.pen !== undefined) s.draw(a.pen);
        if (a.zoom) s.magnify(a.zoom);
      });
      break;
    }
    case "props":
      return catalog(a.query ?? "", a.offset);
    case "add_prop": {
      const prop = (await catalog(a.name)).find((v) => v.name === a.name);
      if (!prop) throw Error("No exact match. Search props first.");
      flushSync(() =>
        s.add("Vector", {
          ...prop,
          hand: "Pen",
          size: 1.35,
          intro: "Draw",
          enter: 1.6,
          start: a.start ?? s.time,
        }),
      );
      break;
    }
    case "effects":
      return s.effects;
    case "add_effect": {
      const effect = s.effects.find((e) => e.name === a.name);
      if (!effect) throw Error("Sound not found");
      flushSync(() => s.addAsset(effect, a.start));
      break;
    }
    case "import_media": {
      const media = asset.parse(await invoke("pick", { ticket }));
      flushSync(() => s.addAsset(media, a.start));
      return media;
    }
    case "backup":
      await invoke("backup", { ticket, project: p });
      return { path: a.path };
    case "restore": {
      const next = project.parse(await invoke("restore", { ticket }));
      flushSync(() => s.open(next));
      return summary(next);
    }
    case "export": {
      const settings = {
        ...p,
        resolution: a.resolution ?? p.resolution,
        fps: a.fps ?? p.fps,
      };
      return { path: await s.output(settings, ticket) };
    }
    case "frame": {
      const t = a.time ?? s.time;
      if (t > duration(p)) throw Error("Time exceeds project duration");
      flushSync(() => {
        s.seek(Math.min(t, duration(p) - 0.00001));
      });
      return {
        ...(await native.snapshot(
          p,
          Math.min(t, duration(p) - 0.00001),
          ticket,
        )),
        path: a.path,
      };
    }
    default:
      throw Error("Unsupported command");
  }
  return { ok: true };
}
export function useAgent(editor: Editor) {
  const ref = useRef(editor);
  ref.current = editor;
  useEffect(() => {
    if (!editor.ready) return;
    let busy = false;
    const off = listen<Request>("agent-request", async ({ payload: req }) => {
      const read = [
        "state",
        "engines",
        "cancel",
        "projects",
        "props",
        "effects",
      ].includes(req.name);
      let held = false;
      let response;
      try {
        const s = ref.current;
        if (!read) {
          if (busy || s.progress || s.speech >= 0 || s.installing)
            throw Error(
              "Editor busy. Inspect state and retry after completion.",
            );
          busy = true;
          held = true;
        }
        const result = await execute(s, req);
        if (held) {
          // Let async React state (voiceover, transcript or export) commit before acknowledging.
          await new Promise((resolve) => setTimeout(resolve, 25));
          if (ref.current.p !== s.p) await native.save(ref.current.p);
        }
        response = {
          result: read
            ? result
            : {
                result,
                active: summary(ref.current.p),
                selection: ref.current.sel,
              },
        };
      } catch (e) {
        response = { error: String(e).slice(0, 3000) };
      } finally {
        if (held) busy = false;
      }
      await invoke("agent_reply", { ticket: req.ticket, response }).catch(
        editor.notice,
      );
    });
    off.then(() => invoke("agent_ready")).catch(editor.notice);
    return () => {
      off.then((stop) => stop());
    };
  }, [editor.ready]);
}
