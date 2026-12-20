import { useEffect, useState, useRef, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AudioLines,
  BarChart3,
  Camera,
  Captions,
  ChartNoAxesCombined,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clapperboard,
  DiamondPlus,
  Film,
  Image,
  LineChart,
  Mic,
  Milestone,
  MousePointer2,
  Paintbrush,
  PenTool,
  PieChart,
  Play,
  Plus,
  Search,
  Square,
  SquareStop,
  Star,
  Timer,
  Triangle,
  Type,
  Upload,
  Volume2,
  Trash2,
  Copy,
  ArrowUp,
  ArrowDown,
  SlidersHorizontal,
  Settings2,
} from "lucide-react";
import { useStudio, tabs } from "./store";
import {
  keyframe,
  tc,
  type Clip,
  type Camera as Key,
  type Asset,
} from "./model";
import { sound, base } from "./native";
export const icons = [
  Paintbrush,
  ChartNoAxesCombined,
  Film,
  Camera,
  Captions,
  AudioLines,
];
export function Btn({
  title,
  run,
  children,
  active = false,
  disabled = false,
}: {
  title: string;
  run: () => void;
  children: ReactNode;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      title={title}
      aria-label={title}
      onClick={run}
      className={"icon " + (active ? "active" : "")}
      disabled={disabled}
    >
      {children}
    </button>
  );
}
function Catalog() {
  const { add, notice } = useStudio(),
    [query, q] = useState(""),
    [page, go] = useState(0),
    [items, set] = useState<[string, string[]][]>([]);
  useEffect(() => {
    let active = true;
    invoke<[string, string][]>("catalog", { q: query, offset: page * 48 })
      .then((data) => {
        if (active) set(data.map(([name, paths]) => [name, JSON.parse(paths)]));
      })
      .catch(notice);
    return () => {
      active = false;
    };
  }, [page, query]);
  return (
    <>
      <div className="line">
        <h4>Vector library</h4>
        <small>5,701</small>
      </div>
      <label className="search">
        <Search />
        <input
          placeholder="Search props"
          value={query}
          onChange={(e) => {
            q(e.target.value);
            go(0);
          }}
        />
      </label>
      <div className="props">
        {items.map(([name, paths]) => (
          <button
            key={name}
            title={"Add " + name}
            aria-label={"Add " + name}
            onClick={() =>
              add("Vector", {
                name,
                paths,
                size: 1.35,
                intro: "Draw",
                enter: 1.6,
                hand: "Pen",
              })
            }
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {paths.map((d, i) => (
                <path key={i} d={d} />
              ))}
            </svg>
          </button>
        ))}
      </div>
      {!items.length && <p>No matching props</p>}
      <div className="line">
        <Btn title="Previous page" disabled={!page} run={() => go(page - 1)}>
          <ChevronLeft />
        </Btn>
        Page {page + 1}
        <Btn
          title="Next page"
          run={() => go(page + 1)}
          disabled={items.length < 48}
        >
          <ChevronRight />
        </Btn>
      </div>
    </>
  );
}
function MediaRow({ a }: { a: Asset }) {
  const { addAsset } = useStudio(),
    audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => audio.current?.pause(), []);
  return (
    <div className="line item">
      {a.kind === "audio" ? (
        <Btn
          title={"Listen to " + a.name}
          run={() => {
            audio.current?.pause();
            audio.current = new Audio(base + a.key);
            void audio.current.play();
          }}
        >
          <Play />
        </Btn>
      ) : a.kind === "image" ? (
        <Image />
      ) : a.kind === "font" ? (
        <Type />
      ) : (
        <Clapperboard />
      )}
      <button title={"Add " + a.name} onClick={() => addAsset(a)}>
        <span>{a.name}</span>
        <Plus />
      </button>
    </div>
  );
}
export function Library() {
  const {
    p,
    tab,
    add,
    addKey,
    action,
    select,
    seek,
    focus,
    draw,
    pen,
    w,
    h,
    effects,
    record,
    recording,
    notice,
    transcribe,
    engine,
    setEngine,
    language,
    setLanguage,
    mode,
    setMode,
    cohere,
    install,
    speech,
    sel,
  } = useStudio();
  const clips = p.clips.filter((c) => sound(p, c)),
    speechClip = clips.find((a) => a.id === sel) ?? clips[0];
  return (
    <aside className="library" key={tab}>
      <h3>
        {
          [
            "Whiteboard",
            "Graphics",
            "Project media",
            "Main camera",
            "Captions",
            "Audio studio",
          ][tabs.indexOf(tab)]
        }
      </h3>
      {tab === "Board" && (
        <>
          <div className="duo">
            <button
              onClick={() => {
                draw(false);
                add("Text", {
                  name: "Text",
                  text: "New text",
                  w: w * 0.65,
                  h: 90,
                  intro: "Rise",
                });
              }}
            >
              <Type />
              Text
            </button>
            <button
              className={pen ? "active" : ""}
              onClick={() => {
                draw(!pen);
                select("");
              }}
            >
              <PenTool />
              Draw
            </button>
          </div>
          <h4>Shapes</h4>
          <div className="shapes">
            {[Circle, Square, Triangle, Star].map((Icon, i) => {
              const shape = (["Circle", "Square", "Triangle", "Star"] as const)[
                i
              ];
              return (
                <Btn
                  key={shape}
                  title={"Add " + shape}
                  run={() =>
                    add("Shape", {
                      shape,
                      name: shape,
                      color: "#3278dd",
                      intro: "Pop",
                    })
                  }
                >
                  <Icon />
                </Btn>
              );
            })}
          </div>
          <hr />
          <Catalog />
        </>
      )}
      {tab === "Graphics" && (
        <>
          <h4>Data & motion</h4>
          <div className="grid">
            {(
              [
                "Bars",
                "Line",
                "Pie",
                "Milestones",
                "Counter",
                "Moon",
                "Orbit",
              ] as const
            ).map((k, i) => {
              const Icon = [
                BarChart3,
                LineChart,
                PieChart,
                Milestone,
                Timer,
                Circle,
                Star,
              ][i];
              return (
                <button
                  key={k}
                  onClick={() =>
                    add(k, {
                      w: ["Moon", "Pie", "Orbit"].includes(k) ? 360 : w * 0.8,
                      h: k === "Counter" ? 110 : 360,
                      enter: 2,
                      intro: "None",
                      dx: 0,
                      dy: 100,
                      color: "#347fe9",
                      size: 85,
                      ...(k === "Milestones"
                        ? {
                            data: [
                              ["1961", 0, "First flight"],
                              ["1969", 0, "Moon landing"],
                              ["1971", 0, "Space station"],
                            ],
                          }
                        : {}),
                    } as Partial<Clip>)
                  }
                >
                  <Icon />
                  {k}
                </button>
              );
            })}
          </div>
          <button
            className="wide"
            onClick={() =>
              add("Text", {
                name: "Highlight",
                text: "Breaking news",
                intro: "Sweep",
                paper: true,
                w: w * 0.7,
                h: 90,
                bold: true,
              })
            }
          >
            Add headline sweep
          </button>
        </>
      )}
      {tab === "Media" && (
        <>
          <button className="wide primary" onClick={() => action("import")}>
            <Upload />
            Import files
          </button>
          <p>
            Video, images, audio and fonts. Imported files are copied into local
            storage.
          </p>
          {p.assets.map((a) => (
            <MediaRow key={a.key} a={a} />
          ))}
        </>
      )}
      {tab === "Camera" && (
        <>
          <button className="wide primary" onClick={() => addKey()}>
            <DiamondPlus />
            Add keyframe
          </button>
          <p>
            Set the playhead, then add a camera position. Drag the stage to pan
            a selected keyframe.
          </p>
          {[...p.camera]
            .sort((a, b) => a.time - b.time)
            .map((k) => (
              <button
                key={k.id}
                className={"wide " + (sel === k.id ? "active" : "")}
                onClick={() => {
                  seek(k.time);
                  select(k.id);
                }}
              >
                <Camera />
                {tc(k.time, p.fps)} · {k.zoom.toFixed(2)}×
              </button>
            ))}
        </>
      )}
      {tab === "Captions" && (
        <>
          <button
            className="wide"
            onClick={() =>
              add("Caption", {
                text: "Edit your caption",
                x: w / 2,
                y: h * 0.84,
                w: w * 0.85,
                h: 82,
                size: 45,
                color: "#ffcb42",
                enter: 0,
              })
            }
          >
            <Plus />
            Add caption
          </button>
          <h4>Offline transcription</h4>
          <select
            aria-label="Transcription engine"
            value={engine}
            onChange={(e) => setEngine(e.target.value as typeof engine)}
          >
            <option value="whisper">Whisper Tiny</option>
            <option value="cohere">Cohere Transcribe 2 Nano</option>
          </select>
          {engine === "cohere" && (
            <>
              <label>
                Language
                <select
                  aria-label="Language"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                >
                  {Object.entries({
                    auto: "Auto-detect",
                    ar: "Arabic",
                    zh: "Mandarin",
                    nl: "Dutch",
                    en: "English",
                    fr: "French",
                    de: "German",
                    el: "Greek",
                    it: "Italian",
                    ja: "Japanese",
                    ko: "Korean",
                    pl: "Polish",
                    pt: "Portuguese",
                    es: "Spanish",
                    vi: "Vietnamese",
                  }).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Style
                <select value={mode} onChange={(e) => setMode(e.target.value)}>
                  <option value="clean">Clean</option>
                  <option value="verbatim">Verbatim</option>
                </select>
              </label>
              {!cohere && (
                <>
                  <p>
                    Download the 912 MB model and local runtime once. Allow 3 GB
                    of disk space. Audio stays on this Mac.
                  </p>
                  <button
                    className="wide primary"
                    onClick={() => install().catch(notice)}
                  >
                    Install Cohere Nano
                  </button>
                </>
              )}
            </>
          )}
          {speechClip ? (
            <>
              <select
                aria-label="Speech source"
                value={speechClip.id}
                onChange={(e) => select(e.target.value)}
              >
                {clips.map((a) => (
                  <option value={a.id} key={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <button
                className="wide primary"
                disabled={engine === "cohere" && !cohere}
                onClick={() => transcribe(speechClip).catch(notice)}
              >
                Transcribe offline
              </button>
            </>
          ) : (
            <button className="wide" onClick={() => action("import")}>
              Import speech
            </button>
          )}
          <p>
            {engine === "whisper"
              ? "Whisper Tiny · Auto-detect language"
              : cohere
                ? "Cohere Nano · Ready offline"
                : "Cohere Nano · Setup required"}
          </p>
          {speech >= 0 && (
            <button onClick={() => invoke("cancel_speech")}>
              Stop {speech}%
            </button>
          )}
          <h4>Transcript</h4>
          {p.clips
            .filter((a) => a.kind === "Caption")
            .sort((a, b) => a.start - b.start)
            .map((a) => (
              <button
                className={"script " + (a.id === sel ? "active" : "")}
                key={a.id}
                onClick={() => {
                  focus(a);
                  seek(a.start);
                }}
              >
                <small>{tc(a.start, p.fps)}</small>
                {a.text}
              </button>
            ))}
        </>
      )}
      {tab === "Audio" && (
        <>
          <button
            className={"wide " + (recording ? "danger" : "")}
            onClick={() => record().catch(notice)}
          >
            {recording ? (
              <>
                <SquareStop />
                Stop recording
              </>
            ) : (
              <>
                <Mic />
                Record voiceover
              </>
            )}
          </button>
          <button className="wide" onClick={() => action("import")}>
            <Upload />
            Import audio
          </button>
          <h4>Sound effects</h4>
          {effects.map((a) => (
            <MediaRow key={a.key} a={a} />
          ))}
          <h4>Mixer</h4>
          {clips.map((a) => (
            <button key={a.id} className="wide" onClick={() => focus(a)}>
              <Volume2 />
              {a.name} · {a.mute ? "Muted" : Math.round(a.gain * 100) + "%"}
            </button>
          ))}
        </>
      )}
    </aside>
  );
}
export function Num({
  label,
  value,
  min = -10000,
  max = 10000,
  step = 1,
  change,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  change: (n: number) => void;
}) {
  const [draft, set] = useState<string | null>(null);
  return (
    <label className="num">
      <span>{label}</span>
      <input
        aria-label={label}
        type="number"
        step={step}
        min={min}
        max={max}
        value={draft ?? +value.toFixed(2)}
        onBlur={() => set(null)}
        onChange={(e) => {
          set(e.target.value);
          const v = e.target.valueAsNumber;
          if (v >= min && v <= max) change(v);
        }}
      />
    </label>
  );
}
export function Inspector() {
  const { p, c, cam, edit, patch, camera, action, addKey, pen, draw, w, h } =
    useStudio();
  if (pen)
    return (
      <aside className="inspect">
        <h3>Freehand</h3>
        <p>
          Draw on the canvas. Each stroke gets its own editable timeline layer.
        </p>
        <button className="wide" onClick={() => draw(false)}>
          <MousePointer2 />
          Finish drawing
        </button>
      </aside>
    );
  if (cam) {
    const field = (
      k: keyof Key,
      label: string,
      min = -10000,
      max = 10000,
      step = 1,
    ) => (
      <Num
        label={label}
        value={Number(cam[k])}
        min={min}
        max={max}
        step={step}
        change={(v) => camera(cam.id, { [k]: v })}
      />
    );
    return (
      <aside className="inspect" key={cam.id}>
        <div className="line">
          <h3>Camera position</h3>
          <Btn title="Delete keyframe" run={() => action("delete")}>
            <Trash2 />
          </Btn>
        </div>
        {field("time", "Time (s)", 0, 10000, 0.1)}
        <h4>Transform</h4>
        <div className="duo">
          {field("x", "X")}
          {field("y", "Y")}
        </div>
        {field("zoom", "Zoom", 0.1, 10, 0.05)}
        {field("angle", "Rotation")}
        {field("blur", "Blur", 0, 40)}
        <select
          value={cam.ease}
          aria-label="Easing"
          onChange={(e) =>
            camera(cam.id, { ease: e.target.value as Key["ease"] })
          }
        >
          {["Linear", "Smooth", "Hold"].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <button className="wide" onClick={() => addKey()}>
          Set position here
        </button>
      </aside>
    );
  }
  if (!c)
    return (
      <aside className="inspect">
        <div className="line">
          <h3>Project</h3>
          <Btn title="Project settings" run={() => action("settings")}>
            <Settings2 />
          </Btn>
        </div>
        <h4>Canvas</h4>
        <div className="facts">
          <span>Aspect ratio</span>
          <b>{p.ratio}</b>
          <span>Resolution</span>
          <b>{p.resolution}</b>
          <span>Frame rate</span>
          <b>{p.fps} fps</b>
        </div>
        <hr />
        <h4>Background</h4>
        <div className="swatches">
          {["#ffffff", "#f7f4ec", "#d9e6f4", "#17263b", "#17181b"].map((bg) => (
            <button
              key={bg}
              aria-label={"Set " + bg}
              style={{ background: bg }}
              className={bg === p.bg ? "picked" : ""}
              onClick={() => edit({ bg })}
            />
          ))}
        </div>
        <label className="color">
          <input
            type="color"
            value={p.bg}
            onChange={(e) => edit({ bg: e.target.value }, "bg")}
          />
          {p.bg.toUpperCase()}
        </label>
        <label>
          <input
            type="checkbox"
            checked={p.grain}
            onChange={(e) => edit({ grain: e.target.checked })}
          />
          Paper texture
        </label>
        <hr />
        <h4>Project files</h4>
        <button className="wide" onClick={() => action("import")}>
          <Upload />
          Import media
        </button>
        <button className="wide" onClick={() => action("backup")}>
          Save .vboard backup
        </button>
      </aside>
    );
  const set = (v: Partial<Clip>) => patch(c.id, v);
  const num = (
    k: keyof Clip,
    label: string,
    min = -10000,
    max = 10000,
    step = 1,
  ) => (
    <Num
      label={label}
      value={+c[k]}
      min={min}
      max={max}
      step={step}
      change={(v) => set({ [k]: v })}
    />
  );
  const choice = (k: keyof Clip, label: string, opts: string[]) => (
    <label>
      {label}
      <select
        value={String(c[k])}
        onChange={(e) => set({ [k]: e.target.value })}
      >
        {opts.map((x) => (
          <option key={x} value={x}>
            {p.assets.find((a) => a.key === x)?.name ?? x}
          </option>
        ))}
      </select>
    </label>
  );
  const check = (k: keyof Clip, label: string) => (
    <label>
      <input
        type="checkbox"
        checked={!!c[k]}
        onChange={(e) => set({ [k]: e.target.checked })}
      />
      {label}
    </label>
  );
  const slider = (k: keyof Clip, label: string, min = 0, max = 1) => (
    <label className="slider">
      {label}
      <input
        type="range"
        min={min}
        max={max}
        step=".01"
        value={+c[k]}
        onChange={(e) => set({ [k]: +e.target.value })}
      />
      <small>{(+c[k]).toFixed(2)}</small>
    </label>
  );
  function move(dir: number) {
    const clips = p.clips.slice(),
      i = clips.indexOf(c!);
    if (!clips[i + dir]) return;
    clips.splice(i, 1);
    clips.splice(i + dir, 0, c!);
    edit({ clips });
  }
  return (
    <aside className="inspect" key={c.id}>
      <div className="line">
        <h3>{c.kind}</h3>
        <div className="actions">
          <Btn title="Move up" run={() => move(1)}>
            <ArrowUp />
          </Btn>
          <Btn title="Move down" run={() => move(-1)}>
            <ArrowDown />
          </Btn>
          <Btn title="Duplicate" run={() => action("duplicate")}>
            <Copy />
          </Btn>
          <Btn title="Delete" run={() => action("delete")}>
            <Trash2 />
          </Btn>
        </div>
      </div>
      <input
        aria-label="Layer name"
        value={c.name}
        onChange={(e) => set({ name: e.target.value })}
      />
      {["Text", "Caption"].includes(c.kind) && (
        <textarea
          aria-label="Content"
          value={c.text}
          onChange={(e) => set({ text: e.target.value, times: [] })}
        />
      )}
      {c.kind === "Caption" &&
        choice("style", "Style", ["Karaoke", "Pop", "Editorial"])}
      {["Text", "Counter"].includes(c.kind) && (
        <>
          {choice("font", "Font", [
            "Helvetica Neue",
            "Avenir Next",
            "Baskerville",
            "Georgia",
            "Menlo",
            "Futura",
            ...p.assets.filter((a) => a.kind === "font").map((a) => a.key),
          ])}
          <div className="duo">
            {check("bold", "Bold")}
            {check("italic", "Italic")}
          </div>
        </>
      )}
      {["Text", "Counter", "Caption", "Sketch", "Vector"].includes(c.kind) &&
        num(
          "size",
          c.kind === "Vector" || c.kind === "Sketch" ? "Stroke" : "Size",
          0.1,
          500,
          c.kind === "Vector" ? 0.1 : 1,
        )}
      {c.kind === "Counter" && (
        <div className="duo">
          {num("dx", "From")}
          {num("dy", "To")}
        </div>
      )}
      {c.kind === "Shape" && (
        <>
          {choice("shape", "Shape", ["Circle", "Square", "Triangle", "Star"])}
          {choice("morph", "Morph to", [
            "None",
            "Circle",
            "Square",
            "Triangle",
            "Star",
          ])}
        </>
      )}
      {["Bars", "Line", "Pie", "Milestones"].includes(c.kind) && (
        <>
          <h4>Data</h4>
          {c.data.map((d, i) => (
            <div className="line data" key={i}>
              {[0, c.kind === "Milestones" ? 2 : 1].map((j) => (
                <input
                  key={j}
                  aria-label={["Label", "Value", "Headline"][j]}
                  type={j === 1 ? "number" : "text"}
                  value={d[j]}
                  onChange={(e) => {
                    const data = structuredClone(c.data);
                    data[i][j] = j === 1 ? +e.target.value : e.target.value;
                    set({ data });
                  }}
                />
              ))}
              <Btn
                title="Remove row"
                run={() => set({ data: c.data.filter((_, n) => n !== i) })}
              >
                <Trash2 />
              </Btn>
            </div>
          ))}
          <button
            className="wide"
            onClick={() => set({ data: [...c.data, ["Label", 40, "Event"]] })}
          >
            Add row
          </button>
          {c.kind === "Milestones" && (
            <button
              className="wide"
              onClick={() =>
                edit({
                  camera: c.data.map((_, i) => ({
                    ...keyframe(c.start + (i * c.duration) / c.data.length),
                    zoom: 1.7,
                    x: c.x - w / 2 + c.w * ((i + 0.5) / c.data.length - 0.5),
                    y: c.y - h / 2,
                  })),
                })
              }
            >
              Replace camera with auto pan
            </button>
          )}
        </>
      )}
      {!["Image", "Video", "Audio", "Moon", "Orbit"].includes(c.kind) && (
        <label className="color">
          <input
            type="color"
            value={c.color}
            onChange={(e) => set({ color: e.target.value })}
          />
          {c.color.toUpperCase()}
        </label>
      )}
      {sound(p, c) && (
        <>
          <h4>Mix</h4>
          {slider("gain", "Gain", 0, 2)}
          {slider("pan", "Pan", -1, 1)}
          {num("fade", "Fade (s)", 0, c.duration, 0.1)}
          <div className="duo">
            {check("mute", "Mute")}
            {check("solo", "Solo")}
          </div>
        </>
      )}
      {["Video", "Image"].includes(c.kind) && (
        <>
          <h4>Color studio</h4>
          {check("keying", "Chroma key")}
          {c.keying && (
            <>
              <label>
                Remove
                <input
                  type="color"
                  value={c.keyColor}
                  onChange={(e) => set({ keyColor: e.target.value })}
                />
              </label>
              {slider("sensitivity", "Threshold")}
              {slider("smooth", "Softness")}
              {slider("spill", "Spill")}
            </>
          )}
          {choice("filter", "Filter", [
            "Natural",
            "Noir",
            "Warm",
            "Documentary",
            "Halftone",
          ])}
          {slider("exposure", "Exposure", -2, 2)}
          {slider("contrast", "Contrast", 0, 2)}
          {slider("saturation", "Saturation", 0, 2)}
          {slider("warmth", "Warmth", -1, 1)}
        </>
      )}
      <hr />
      <h4>Timing</h4>
      <div className="duo">
        {num("start", "Start", 0, 86400, 0.1)}
        {num("duration", "Len", 0.05, 86400, 0.1)}
      </div>
      {c.kind !== "Audio" && (
        <>
          {choice("intro", "Enter", [
            "None",
            "Fade",
            "Rise",
            "Pop",
            "Sweep",
            ...(["Vector", "Sketch"].includes(c.kind) ? ["Draw"] : []),
          ])}
          <div className="duo">
            {num("enter", "In", 0, c.duration, 0.1)}
            {num("exit", "Out", 0, c.duration, 0.1)}
          </div>
          {c.intro === "Draw" && choice("hand", "Tip", ["None", "Pen", "Hand"])}
          <hr />
          <h4>
            <SlidersHorizontal />
            Transform
          </h4>
          <div className="duo">
            {num("x", "X")}
            {num("y", "Y")}
            {num("w", "W", 1)}
            {num("h", "H", 1)}
          </div>
          {num("angle", "Rotation")}
          {slider("alpha", "Opacity")}
          {check("paper", "Paper cutout")}
          <h4>Motion</h4>
          {choice("motion", "Path", ["Still", "Drift", "Curve", "Orbit"])}
          {c.motion !== "Still" && (
            <>
              <div className="duo">
                {num("dx", "ΔX")}
                {num("dy", "ΔY")}
              </div>
              {c.motion === "Curve" && num("bend", "Curve")}
              {check("orient", "Follow path")}
            </>
          )}
        </>
      )}
    </aside>
  );
}
