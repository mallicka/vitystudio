import { useState, useEffect, useRef, useMemo } from "react";
import {
  ChevronDown,
  Check,
  Undo2,
  Redo2,
  House,
  Download,
  Plus,
  X,
  FolderOpen,
  PanelLeft,
  FileArchive,
  Mic,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { Store, useStudio, useEditor, tabs } from "./store";
import { Btn, Library, Inspector, icons } from "./Panels";
import { Stage, Timeline } from "./Stage";
import { starter, dims, duration, type Project } from "./model";
import { render } from "./render";
import { sources } from "./native";
import "./App.css";
import { useAgent } from "./bridge";
function Card({
  item,
  template = false,
}: {
  item: Project;
  template?: boolean;
}) {
  const cv = useRef<HTMLCanvasElement>(null),
    { open, rev } = useStudio(),
    [w, h] = dims(item, 270);
  useEffect(() => {
    render(cv.current!, item, Math.min(2.6, duration(item) * 0.45), sources);
  }, [item, rev]);
  return (
    <button className="card" onClick={() => open(item)}>
      <div>
        <canvas width={w} height={h} ref={cv} />
      </div>
      <b>{item.name}</b>
      <small>
        {template ? item.ratio : new Date(item.modified).toLocaleDateString()} ·{" "}
        {item.resolution}
      </small>
    </button>
  );
}
function Modal() {
  const {
    p,
    modal,
    action,
    open,
    show,
    recent,
    edit,
    blank,
    output,
    progress,
    job,
    engine,
    installing,
    speech,
  } = useStudio();
  const [s, set] = useState<Project>(() => (modal === "new" ? blank() : p));
  const dialog = useRef<HTMLDialogElement>(null);
  const templates = useMemo(() => [0, 1, 2, 3].map(starter), []);
  const exp = modal === "export";
  const [w, h] = dims(
    s,
    { "720p": 720, "1080p": 1080, "4K": 2160 }[s.resolution],
  );
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  function options(
    key: "ratio" | "fps" | "resolution",
    items: (number | string)[],
  ) {
    return (
      <div className="choices">
        {items.map((v) => (
          <button
            key={v}
            className={v === s[key] ? "active" : ""}
            onClick={() => set({ ...s, [key]: v })}
          >
            {v}
            {key === "fps" ? " fps" : ""}
          </button>
        ))}
      </div>
    );
  }
  function submit() {
    if (exp) {
      void output(s);
      return;
    }
    if (modal === "new") open(s);
    else edit(s);
    show("");
  }
  return (
    <dialog
      ref={dialog}
      className={modal === "home" ? "projects" : ""}
      onCancel={(e) => {
        e.preventDefault();
        if (!progress && speech < 0) show("");
      }}
    >
      {installing ? (
        <>
          <h2>Installing Cohere Nano</h2>
          <p>{installing}</p>
          <progress />
          <p>
            Keep VityStudio open while setup completes. Audio stays on this Mac.
          </p>
        </>
      ) : speech >= 0 ? (
        <>
          <h2>Transcribing offline</h2>
          <p>
            {engine === "cohere" ? "Cohere Nano" : "Whisper Tiny"} · {speech}%
          </p>
          <progress value={speech} max={100} />
          <button className="wide" onClick={() => invoke("cancel_speech")}>
            Stop transcription
          </button>
        </>
      ) : progress ? (
        <>
          <h2>Exporting movie</h2>
          <p>{progress}</p>
          <progress value={Number.parseInt(progress) || undefined} max={100} />
          <button
            className="wide"
            disabled={progress.startsWith("Finishing")}
            onClick={() => job.current?.abort()}
          >
            Cancel export
          </button>
        </>
      ) : (
        <>
          <div className="line">
            <h2>
              {modal === "home"
                ? "Projects"
                : modal === "new"
                  ? "New project"
                  : exp
                    ? "Export movie"
                    : "Project settings"}
            </h2>
            <Btn title="Close" run={() => show("")}>
              <X />
            </Btn>
          </div>
          {modal === "home" ? (
            <>
              <div className="actions">
                <button className="primary" onClick={() => action("new")}>
                  <Plus />
                  New project
                </button>
                <button onClick={() => action("restore")}>
                  <FolderOpen />
                  Restore backup
                </button>
              </div>
              <h4>Start from a template</h4>
              <div className="cards">
                {templates.map((item) => (
                  <Card item={item} key={item.id} template />
                ))}
              </div>
              <h4>Recent projects</h4>
              <div className="cards">
                {recent.map((item) => (
                  <Card item={item} key={item.id} />
                ))}
              </div>
            </>
          ) : (
            <>
              {!exp && (
                <>
                  <h4>Project name</h4>
                  <input
                    aria-label="Project name"
                    autoFocus
                    value={s.name}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => set({ ...s, name: e.target.value })}
                  />
                  <h4>Aspect ratio</h4>
                  {options("ratio", ["16:9", "9:16", "1:1"])}
                </>
              )}
              <h4>Resolution</h4>
              {options("resolution", ["720p", "1080p", "4K"])}
              <h4>Frame rate</h4>
              {options("fps", [24, 30, 60])}
              {exp ? (
                <p>
                  H.264 MP4 · {w} × {h} · {duration(s).toFixed(2)} seconds
                  <br />
                  Apple VideoToolbox ·{" "}
                  {
                    s.clips.filter(
                      (a) =>
                        s.assets.some((f) => f.key === a.file && f.sound) &&
                        !a.mute &&
                        !a.hidden,
                    ).length
                  }{" "}
                  audio track(s)
                </p>
              ) : (
                <>
                  <h4>Background</h4>
                  <div className="choices">
                    {["White", "Paper", "Dark"].map((v, i) => (
                      <button
                        key={v}
                        onClick={() =>
                          set({
                            ...s,
                            bg: ["#ffffff", "#f7f4ec", "#17181b"][i],
                            grain: i === 1,
                          })
                        }
                        className={
                          s.bg === ["#ffffff", "#f7f4ec", "#17181b"][i]
                            ? "active"
                            : ""
                        }
                      >
                        {v}
                      </button>
                    ))}
                    <input
                      aria-label="Background color"
                      type="color"
                      value={s.bg}
                      onChange={(e) => set({ ...s, bg: e.target.value })}
                    />
                  </div>
                </>
              )}
              <button
                className="primary wide submit"
                disabled={!s.name.trim()}
                onClick={submit}
              >
                {exp
                  ? "Export " + s.resolution + " MP4"
                  : modal === "new"
                    ? "Create project"
                    : "Save changes"}
              </button>
            </>
          )}
        </>
      )}
    </dialog>
  );
}
function Workspace() {
  const {
    p,
    tab,
    action,
    ready,
    preview,
    status,
    message,
    modal,
    canUndo,
    canRedo,
    draw,
    recording,
    record,
    notice,
    speech,
    installing,
    sel,
    select,
  } = useStudio();
  const [expanded, toggle] = useState(true);
  return (
    <main className={preview ? "preview" : ""}>
      <header data-tauri-drag-region="">
        <Btn title="Projects ⌘O" run={() => action("home")}>
          <House />
        </Btn>
        <i />
        <Btn title="Undo ⌘Z" run={() => action("undo")} disabled={!canUndo}>
          <Undo2 />
        </Btn>
        <Btn title="Redo ⇧⌘Z" run={() => action("redo")} disabled={!canRedo}>
          <Redo2 />
        </Btn>
        <div className="stretch" data-tauri-drag-region="" />
        <button className="name" onClick={() => action("settings")}>
          <span>{p.name}</span>
          <ChevronDown />
        </button>
        <div className="stretch" data-tauri-drag-region="" />
        {recording ? (
          <button className="danger" onClick={() => record().catch(notice)}>
            <Mic />
            Stop recording
          </button>
        ) : (
          <small>
            {status === "Saved" && <Check />}
            {status}
          </small>
        )}
        <Btn title="Save project backup" run={() => action("backup")}>
          <FileArchive />
        </Btn>
        <button
          className="primary"
          disabled={!ready}
          onClick={() => action("export")}
        >
          <Download />
          Export
        </button>
      </header>
      <div className="middle">
        {!preview && (
          <>
            <nav>
              {tabs.map((t, i) => {
                const Icon = icons[i];
                return (
                  <button
                    className={t === tab && expanded ? "active" : ""}
                    key={t}
                    onClick={() => {
                      if (tab === t) toggle(!expanded);
                      else toggle(true);
                      action(t);
                      draw(false);
                      if (t === "Camera" && sel) select("");
                    }}
                  >
                    <Icon />
                    {t}
                  </button>
                );
              })}
              <div className="stretch" />
              <Btn title="Toggle library" run={() => toggle(!expanded)}>
                <PanelLeft />
              </Btn>
            </nav>
            {expanded && <Library />}
          </>
        )}
        <Stage />
        {!preview && <Inspector />}
      </div>
      {!preview && <Timeline />}
      {(modal || speech >= 0 || installing) && <Modal key={modal} />}
      {message && <output role="status">{message}</output>}
    </main>
  );
}
export default function App() {
  const state = useEditor();
  useAgent(state);
  return (
    <Store.Provider value={state}>
      <Workspace />
    </Store.Provider>
  );
}
