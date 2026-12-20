import { createContext, useContext, useState, useEffect, useRef } from "react";
import { invoke, Channel } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { z } from "zod";
import {
  blank,
  starter,
  dims,
  duration,
  project,
  uid,
  layer,
  asset,
  keyframe,
  cameraAt,
  clamp,
  split,
  type Project,
  type Clip,
  type Asset,
  type Camera,
} from "./model";
import * as native from "./native";
export const tabs = [
  "Board",
  "Graphics",
  "Media",
  "Camera",
  "Captions",
  "Audio",
] as const;
type Tab = (typeof tabs)[number];
type Modal = "home" | "new" | "settings" | "export" | "";
export function useEditor() {
  const [p, set] = useState(() => starter()),
    [recent, recents] = useState<Project[]>([]),
    [effects, fx] = useState<Asset[]>([]),
    [ready, start] = useState(false);
  const [modal, show] = useState<Modal>(""),
    [tab, switchTab] = useState<Tab>("Board"),
    [sel, select] = useState(""),
    [pen, draw] = useState(false),
    [zoom, magnify] = useState(1),
    [preview, previewing] = useState(false);
  const [time, setTime] = useState(2.6),
    [playing, play] = useState(false),
    [rev, redraw] = useState(0),
    [status, setStatus] = useState("Opening…"),
    [message, msg] = useState(""),
    [recording, rec] = useState(false);
  const [progress, report] = useState(""),
    [speech, percent] = useState(-1);
  const [engine, setEngine] = useState<"whisper" | "cohere">("whisper");
  const [language, setLanguage] = useState("auto"),
    [mode, setMode] = useState("clean"),
    [cohere, installed] = useState(false),
    [installing, stage] = useState("");
  useEffect(() => {
    invoke<{ cohere: boolean }>("engines")
      .then((a) => installed(a.cohere))
      .catch(notice);
  }, []);
  async function install() {
    stage("Preparing download…");
    const progress = new Channel<string>();
    progress.onmessage = stage;
    try {
      await invoke("install_cohere", { progress });
      installed(true);
      notice("Cohere Nano is ready offline");
    } finally {
      stage("");
    }
  }
  const startRecord = useRef(0),
    levels = useRef<number[]>([]),
    job = useRef<AbortController | null>(null),
    toast = useRef(0);
  const history = useRef<Project[]>([]),
    future = useRef<Project[]>([]),
    group = useRef(""),
    last = useRef(0);
  const c = p.clips.find((a) => a.id === sel),
    cam = p.camera.find((a) => a.id === sel);
  const [w, h] = dims(p),
    end = duration(p);
  function notice(s: unknown) {
    msg(String(s).slice(0, 280));
    clearTimeout(toast.current);
    toast.current = window.setTimeout(() => msg(""), 4800);
  }
  function edit(changes: Partial<Project>, key = "") {
    if (!key || key !== group.current || Date.now() - last.current > 650) {
      history.current = [...history.current.slice(-79), p];
      future.current = [];
    }
    group.current = key;
    last.current = Date.now();
    set({ ...p, ...changes, modified: new Date().toISOString() });
  }
  function undo(forward = false) {
    const stack = forward ? future : history,
      other = forward ? history : future;
    const prev = stack.current.pop();
    if (prev) {
      other.current.push(p);
      set({ ...prev, modified: new Date().toISOString() });
      group.current = "";
    }
  }
  function patch(id: string, values: Partial<Clip>) {
    edit(
      { clips: p.clips.map((a) => (a.id === id ? { ...a, ...values } : a)) },
      id + Object.keys(values).join(),
    );
  }
  function camera(id: string, values: Partial<Camera>) {
    edit(
      { camera: p.camera.map((a) => (a.id === id ? { ...a, ...values } : a)) },
      id + Object.keys(values).join(),
    );
  }
  function addKey(at = time) {
    const existing = p.camera.find((k) => Math.abs(k.time - at) < 0.01);
    const k = existing ?? { ...keyframe(at), ...cameraAt(p.camera, at) };
    if (!existing) edit({ camera: [...p.camera, k] });
    select(k.id);
    switchTab("Camera");
  }
  function seek(t: number) {
    play(false);
    setTime(Math.max(0, t));
  }
  useEffect(() => {
    if (time > end && p.clips.length) seek(end);
  }, [end]);
  function focus(a: Clip) {
    select(a.id);
    draw(false);
    if (time < a.start || time >= a.start + a.duration)
      seek(a.start + Math.min(a.duration * 0.5, a.enter + 0.1));
  }
  function toggle() {
    if (playing) {
      play(false);
      return;
    }
    native.enableAudio();
    if (time >= end - 0.01) setTime(0);
    play(true);
  }
  function add(kind: Clip["kind"], values: Partial<Clip> = {}, file?: Asset) {
    const pos = cameraAt(p.camera, time),
      at = time >= end && p.clips.length ? end : time;
    const a = layer(kind, {
      start: at,
      x: w / 2 + pos.x,
      y: h / 2 + pos.y,
      color: parseInt(p.bg.slice(1, 3), 16) < 110 ? "#f5f4ec" : "#192b42",
      ...values,
    });
    edit({
      clips: [...p.clips, a],
      assets:
        file && !p.assets.some((b) => b.key === file.key)
          ? [...p.assets, file]
          : p.assets,
    });
    select(a.id);
    seek(a.start + Math.min(a.duration * 0.4, a.enter || 0));
  }
  function addAsset(a: Asset, at = time) {
    if (a.kind === "font") {
      edit({
        assets: [...p.assets.filter((i) => i.key !== a.key), a],
        clips: p.clips.map((i) => (i.id === sel ? { ...i, font: a.key } : i)),
      });
      notice("Font added to this project");
      return;
    }
    const kind =
      a.kind === "video" ? "Video" : a.kind === "audio" ? "Audio" : "Image";
    add(
      kind,
      {
        name: a.name,
        file: a.key,
        start: at,
        w: w * 0.9,
        h: h * 0.9,
        duration: Math.max(0.1, a.length || 6),
        enter: 0,
        intro: "None",
      },
      a,
    );
  }
  async function pick() {
    play(false);
    const a = asset.nullable().parse(await invoke("pick"));
    if (a) addAsset(a);
  }
  async function record() {
    if (recording) {
      try {
        addAsset(asset.parse(await invoke("stop")), startRecord.current);
      } finally {
        rec(false);
        levels.current = [];
      }
      return;
    }
    play(false);
    const meter = new Channel<number[]>();
    meter.onmessage = (v) => {
      levels.current = v;
    };
    startRecord.current = time;
    await invoke("record", { meter });
    rec(true);
  }
  async function transcribe(
    a: Clip,
    chosen = engine,
    lang = language,
    style = mode,
  ) {
    if (chosen === "cohere" && !cohere) throw Error("Run install_cohere first");
    setEngine(chosen);
    if (a.duration > 3600) {
      throw Error("Split the clip into sections of up to one hour first.");
    }
    play(false);
    percent(0);
    const progress = new Channel<number>();
    progress.onmessage = (n) => percent(n);
    try {
      const result = z
        .array(
          z.object({
            text: z.string(),
            start: z.number(),
            end: z.number(),
            times: z.array(z.number()),
          }),
        )
        .parse(
          await invoke("transcribe", {
            file: a.file,
            engine: chosen,
            language: lang,
            mode: style,
            offset: a.offset,
            duration: a.duration,
            progress,
          }),
        );
      const clips = result.map((r) =>
        layer("Caption", {
          name: "Speech",
          text: r.text,
          times: r.times,
          start: a.start + r.start,
          duration: Math.max(0.15, r.end - r.start),
          enter: 0,
          x: w / 2,
          y: h * 0.84,
          w: w * 0.87,
          h: 90,
          size: Math.min(54, w * 0.049),
          color: "#ffca46",
        }),
      );
      if (!clips.length) {
        throw Error("No speech detected");
      }
      edit({ clips: [...p.clips, ...clips] });
      focus(clips[0]);
      return clips;
    } finally {
      percent(-1);
    }
  }
  async function output(settings: Project, ticket?: string) {
    play(false);
    const controller = new AbortController();
    job.current = controller;
    report(ticket ? "Preparing frames…" : "Choose a destination…");
    const started = performance.now();
    try {
      const path = await native.movie(
        settings,
        controller.signal,
        (i, n) => {
          const eta = Math.ceil(
            (((performance.now() - started) / 1000) * (n - i)) / i,
          );
          report(
            i === n
              ? "Finishing movie…"
              : Math.round((i / n) * 100) +
                  "%   ·   Frame " +
                  i +
                  " / " +
                  n +
                  "   ·   " +
                  eta +
                  "s left",
          );
        },
        ticket,
      );
      if (path) {
        show("");
        notice("Exported " + path);
        return path;
      }
    } catch (e) {
      if (ticket) throw e;
      if (controller.signal.aborted) notice("Export canceled");
      else notice(e);
    } finally {
      job.current = null;
      report("");
      redraw((n) => n + 1);
    }
  }
  function open(next: Project) {
    if (ready && next.id !== p.id) void native.save(p).catch(notice);
    history.current = [];
    future.current = [];
    group.current = "";
    set(ready ? { ...next, modified: new Date().toISOString() } : next);
    seek(next.clips.length ? Math.min(2.6, duration(next) * 0.45) : 0);
    select("");
    switchTab("Board");
    magnify(1);
    draw(false);
    show("");
    previewing(false);
  }
  function action(id: string) {
    if (installing || progress || recording || speech >= 0) return;
    if (modal && !["restore", "new", "home"].includes(id)) return;
    if (tabs.includes(id as Tab)) {
      switchTab(id as Tab);
      draw(false);
      return;
    }
    switch (id) {
      case "home":
      case "new":
      case "settings":
      case "export":
        play(false);
        show(id);
        break;
      case "play":
        toggle();
        break;
      case "undo":
        undo();
        break;
      case "redo":
        undo(true);
        break;
      case "import":
        pick().catch(notice);
        break;
      case "save":
        native
          .save(p)
          .then(() => notice("Project saved"))
          .catch(notice);
        break;
      case "backup":
        play(false);
        invoke("backup", { project: p })
          .then((ok) => ok && notice("Backup saved"))
          .catch(notice);
        break;
      case "restore":
        invoke("restore")
          .then((raw) => {
            if (raw) open(project.parse(raw));
          })
          .catch(notice);
        break;
      case "delete":
        if (c || cam) {
          edit({
            clips: p.clips.filter((a) => a !== c),
            camera: p.camera.filter((a) => a !== cam),
          });
          select("");
        }
        break;
      case "duplicate":
        if (c) {
          const copy = { ...c, id: uid(), start: c.start + c.duration };
          edit({ clips: [...p.clips, copy] });
          focus(copy);
        }
        break;
      case "split":
        if (c) {
          const parts = split(c, time);
          if (parts.length < 2) {
            notice("Move the playhead inside the selected clip");
            break;
          }
          edit({ clips: p.clips.flatMap((a) => (a === c ? parts : a)) });
          select(parts[1].id);
        }
        break;
    }
  }
  const current = useRef(action);
  current.current = action;
  useEffect(() => {
    let live = true;
    invoke("bootstrap")
      .then((raw) => {
        if (!live) return;
        const data = native.boot.parse(raw);
        native.init(data.base);
        fx(data.effects);
        const list = data.projects
          .flatMap((v) => {
            const item = project.safeParse(v);
            return item.success ? [item.data] : [];
          })
          .sort((a, b) => b.modified.localeCompare(a.modified));
        recents(list);
        if (list.length) open(list[0]);
        start(true);
        if (list.length < data.projects.length)
          notice(
            "Some projects could not be opened. Their files are unchanged.",
          );
      })
      .catch(notice);
    const off = listen<string>("menu-action", (e) =>
      current.current(e.payload),
    ).catch(() => undefined);
    return () => {
      live = false;
      off.then((f) => f?.());
    };
  }, []);
  useEffect(() => {
    if (!ready) return;
    native.loadMedia(p, () => redraw((n) => n + 1), notice);
    setStatus("Saving…");
    recents((list) => [p, ...list.filter((a) => a.id !== p.id)]);
    let live = true;
    const timer = setTimeout(
      () =>
        native
          .save(p)
          .then(() => {
            if (live) setStatus("Saved");
          })
          .catch((e) => {
            setStatus("Save failed");
            notice(e);
          }),
      180,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [p, ready]);
  useEffect(() => {
    if (!playing) return;
    const began = performance.now(),
      initial = time;
    let id = 0;
    function step(now: number) {
      const t = initial + (now - began) / 1000;
      if (t >= end) {
        play(false);
        setTime(end);
      } else {
        setTime(t);
        id = requestAnimationFrame(step);
      }
    }
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [playing, end]);
  useEffect(() => {
    if (ready && !job.current) native.sync(p, time, playing);
  }, [p, time, playing, ready, rev]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (installing || speech >= 0 || progress) return;
      if (e.key === "Escape") {
        show("");
        draw(false);
        previewing(false);
        select("");
        return;
      }
      if (
        modal ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        e.metaKey
      )
        return;
      if (e.code === "Space") {
        e.preventDefault();
        action("play");
      }
      if (e.key === "Backspace" || e.key === "Delete") action("delete");
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        seek(
          clamp(
            time +
              (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 1 : 1 / p.fps),
            0,
            end,
          ),
        );
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return {
    p,
    c,
    cam,
    sel,
    select,
    edit,
    patch,
    camera,
    addKey,
    add,
    focus,
    action,
    time,
    seek,
    playing,
    end,
    tab,
    switchTab,
    modal,
    show,
    ready,
    recent,
    open,
    blank,
    preview,
    previewing,
    pen,
    draw,
    zoom,
    magnify,
    rev,
    status,
    message,
    notice,
    record,
    recording,
    levels,
    transcribe,
    engine,
    setEngine,
    language,
    setLanguage,
    mode,
    setMode,
    installing,
    install,
    cohere,
    play,
    speech,
    output,
    progress,
    job,
    effects,
    addAsset,
    w,
    h,
    canUndo: !!history.current.length,
    canRedo: !!future.current.length,
  };
}
export const Store = createContext<ReturnType<typeof useEditor>>(null!);
export const useStudio = () => useContext(Store);
