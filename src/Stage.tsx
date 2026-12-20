import { useRef, useEffect, useState, type PointerEvent } from "react";
import { useStudio } from "./store";
import { render, cameraMatrix, matrix } from "./render";
import { sources, levels } from "./native";
import { clamp, tc, evaluateSceneAt, type Clip } from "./model";
import { Btn } from "./Panels";
import {
  Maximize,
  Minimize,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Minus,
  Plus,
  Scissors,
  Trash2,
  Copy,
  Camera,
  Eye,
  EyeOff,
  AudioLines,
  Type,
  Orbit,
  Shapes,
  Clapperboard,
  Image,
  Captions,
  PenLine,
  ChartColumn,
  DiamondPlus,
} from "lucide-react";
export function Stage() {
  const {
    p,
    c,
    cam,
    time,
    w,
    h,
    rev,
    playing,
    end,
    seek,
    select,
    patch,
    camera,
    pen,
    add,
    zoom,
    magnify,
    preview,
    previewing,
    action,
    job,
  } = useStudio();
  const cv = useRef<HTMLCanvasElement>(null),
    overlay = useRef<HTMLCanvasElement>(null),
    box = useRef<HTMLDivElement>(null);
  const [ratio, resize] = useState(1),
    drag = useRef<
      ((x: number, y: number, f: number, done: boolean) => void) | null
    >(null);
  useEffect(() => {
    const obs = new ResizeObserver(([e]) =>
      resize(
        Math.min(
          (e.contentRect.width - 76) / w,
          (e.contentRect.height - 66) / h,
        ),
      ),
    );
    obs.observe(box.current!);
    return () => obs.disconnect();
  }, [w, h]);
  const scale = ratio * (preview ? 1 : zoom);
  useEffect(() => {
    if (job.current) return;
    const frame = render(
      cv.current!,
      p,
      Math.min(time, end - 0.00001),
      sources,
    );
    const g = overlay.current!.getContext("2d")!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w * 2, h * 2);
    const a = frame.layers.find((a) => a.id === c?.id);
    if (!a || playing || preview || pen || a.scale < 0.05) return;
    const m = matrix(a, cameraMatrix(p, frame.camera));
    g.scale(2, 2);
    g.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    const unit = 1 / Math.max(0.05, scale * a.scale * frame.camera.zoom);
    g.lineWidth = 1.4 * unit;
    g.strokeStyle = "#348cff";
    g.fillStyle = "white";
    g.strokeRect(-a.w / 2, -a.h / 2, a.w, a.h);
    for (const x of [-a.w / 2, a.w / 2])
      for (const y of [-a.h / 2, a.h / 2]) {
        g.fillRect(x - unit * 3, y - unit * 3, 6 * unit, 6 * unit);
        g.strokeRect(x - unit * 3, y - unit * 3, 6 * unit, 6 * unit);
      }
  }, [p, time, c, playing, rev, preview, pen, scale, w, h, end, job]);
  function coord(e: PointerEvent) {
    const r = cv.current!.getBoundingClientRect();
    return new DOMPoint(
      ((e.clientX - r.left) * w) / r.width,
      ((e.clientY - r.top) * h) / r.height,
    );
  }
  function down(e: PointerEvent) {
    if (preview) {
      action("play");
      return;
    }
    seek(time);
    e.currentTarget.setPointerCapture(e.pointerId);
    const frame = evaluateSceneAt(p, time),
      view = cameraMatrix(p, frame.camera),
      start = coord(e),
      s = start.matrixTransform(view.inverse());
    if (pen) {
      const points = [[s.x, s.y, e.pressure]];
      const g = overlay.current!.getContext("2d")!;
      g.setTransform(2, 0, 0, 2, 0, 0);
      g.transform(view.a, view.b, view.c, view.d, view.e, view.f);
      g.beginPath();
      g.moveTo(s.x, s.y);
      g.strokeStyle = "#347bdc";
      g.lineWidth = 7;
      g.lineCap = "round";
      drag.current = (x, y, f, done) => {
        const q = new DOMPoint(x, y).matrixTransform(view.inverse());
        points.push([q.x, q.y, f]);
        g.lineTo(q.x, q.y);
        g.stroke();
        if (done) {
          const xs = points.map((a) => a[0]),
            ys = points.map((a) => a[1]),
            cx = (Math.max(...xs) + Math.min(...xs)) / 2,
            cy = (Math.max(...ys) + Math.min(...ys)) / 2;
          add("Sketch", {
            name: "Freehand",
            size: 7,
            color: "#347bdc",
            x: cx,
            y: cy,
            w: Math.max(...xs) - Math.min(...xs) + 12,
            h: Math.max(...ys) - Math.min(...ys) + 12,
            points: points.map(([x, y, f]) => [x - cx, y - cy, f]),
            intro: "Draw",
            enter: 1.4,
            hand: "Pen",
          });
        }
      };
      return;
    }
    if (cam) {
      drag.current = (x, y) => {
        const q = new DOMPoint(x, y).matrixTransform(view.inverse());
        camera(cam.id, { x: cam.x + s.x - q.x, y: cam.y + s.y - q.y });
      };
      return;
    }
    for (const a of frame.layers.reverse()) {
      const inv = matrix(a, view).inverse(),
        pt = start.matrixTransform(inv);
      if (
        Math.abs(pt.x) > a.w / 2 + 8 ||
        Math.abs(pt.y) > a.h / 2 + 8 ||
        a.scale < 0.01
      )
        continue;
      select(a.id);
      const original = p.clips.find((c) => c.id === a.id)!;
      const corner =
        c?.id === a.id &&
        Math.abs(Math.abs(pt.x) - a.w / 2) < 14 &&
        Math.abs(Math.abs(pt.y) - a.h / 2) < 14;
      drag.current = (x, y) => {
        const q = new DOMPoint(x, y);
        if (corner) {
          const v = q.matrixTransform(inv);
          patch(a.id, {
            w: clamp(2 * Math.abs(v.x), 15, 10000),
            h: clamp(2 * Math.abs(v.y), 15, 10000),
          });
        } else {
          const b =
              a.kind === "Caption" ? q : q.matrixTransform(view.inverse()),
            base = a.kind === "Caption" ? start : s;
          patch(a.id, {
            x: original.x + b.x - base.x,
            y: original.y + b.y - base.y,
          });
        }
      };
      return;
    }
    select("");
  }
  function move(e: PointerEvent, done = false) {
    const q = coord(e);
    if (done && !pen) {
      drag.current = null;
      return;
    }
    drag.current?.(q.x, q.y, e.pressure, done);
    if (done) drag.current = null;
  }
  return (
    <section className="stage">
      <div className="work" ref={box}>
        <div
          className="sheet"
          style={{
            width: w * scale,
            height: h * scale,
            cursor: pen ? "crosshair" : cam ? "grab" : "default",
          }}
        >
          <canvas ref={cv} width={w * 2} height={h * 2} />
          <canvas
            aria-label="Interactive canvas"
            ref={overlay}
            width={w * 2}
            height={h * 2}
            onPointerDown={down}
            onPointerMove={(e) => move(e)}
            onPointerUp={(e) => move(e, true)}
            onPointerCancel={() => (drag.current = null)}
          />
        </div>
      </div>
      <div className="transport">
        <div className="actions">
          <Btn
            title="Zoom out"
            run={() => magnify(clamp(zoom - 0.15, 0.25, 3))}
          >
            <Minus />
          </Btn>
          <button title="Fit canvas" onClick={() => magnify(1)}>
            {zoom === 1 ? "Fit" : Math.round(zoom * 100) + "%"}
          </button>
          <Btn title="Zoom in" run={() => magnify(clamp(zoom + 0.15, 0.25, 3))}>
            <Plus />
          </Btn>
        </div>
        <div className="actions playback">
          <Btn title="Go to start" run={() => seek(0)}>
            <SkipBack />
          </Btn>
          <Btn title={playing ? "Pause" : "Play"} run={() => action("play")}>
            {playing ? <Pause /> : <Play />}
          </Btn>
          <Btn title="Go to end" run={() => seek(end)}>
            <SkipForward />
          </Btn>
        </div>
        <div className="actions">
          <code>
            {tc(Math.min(time, end), p.fps)} <span>/ {tc(end, p.fps)}</span>
          </code>
          <Btn
            title={preview ? "Exit preview" : "Preview"}
            run={() => previewing(!preview)}
          >
            {preview ? <Minimize /> : <Maximize />}
          </Btn>
        </div>
      </div>
    </section>
  );
}
function Meter() {
  const { levels: live, recording, playing } = useStudio(),
    refs = useRef<(HTMLElement | null)[]>([]);
  useEffect(() => {
    let handle = 0;
    function meter() {
      const v = recording ? live.current : playing ? levels() : [];
      refs.current.forEach((el, i) => {
        if (el)
          el.style.width =
            clamp(1 + (20 * Math.log10(v[i] || 0.0001)) / 60) * 100 + "%";
      });
      if (playing || recording) handle = requestAnimationFrame(meter);
    }
    meter();
    return () => cancelAnimationFrame(handle);
  }, [playing, recording, live]);
  return (
    <div className="meter" title="Stereo peak · −60 to 0 dBFS">
      <AudioLines />
      <div>
        {[0, 1].map((i) => (
          <div key={i}>
            <i
              ref={(el) => {
                refs.current[i] = el;
              }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
const palette = {
  Text: "blue",
  Audio: "green",
  Orbit: "gold",
  Moon: "teal",
  Sketch: "teal",
  Vector: "teal",
  Video: "blue",
  Image: "blue",
  Caption: "gold",
};
function trackIcon(kind: Clip["kind"]) {
  return (
    (
      {
        Text: Type,
        Audio: AudioLines,
        Orbit: Orbit,
        Moon: Image,
        Sketch: PenLine,
        Vector: Shapes,
        Video: Clapperboard,
        Image: Image,
        Caption: Captions,
        Shape: Shapes,
      } as Record<string, typeof Type>
    )[kind] ?? ChartColumn
  );
}
export function Timeline() {
  const {
    p,
    c,
    cam,
    time,
    end,
    sel,
    select,
    seek,
    patch,
    focus,
    action,
    addKey,
    switchTab,
  } = useStudio();
  const [px, scale] = useState(76),
    drag = useRef<((x: number) => void) | null>(null),
    scroll = useRef<HTMLDivElement>(null);
  const step = Math.max(px < 47 ? 2 : 1, Math.ceil(end / 500)),
    length = Math.max(15, Math.ceil(end + 2));
  function capture(e: PointerEvent, fn: (x: number) => void) {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = fn;
  }
  function scrub(e: PointerEvent) {
    const rect = e.currentTarget.getBoundingClientRect(),
      update = (x: number) => seek(clamp((x - rect.left) / px, 0, length));
    capture(e, update);
    update(e.clientX);
  }
  function trim(e: PointerEvent, a: Clip, k: string) {
    const start = e.clientX;
    capture(e, (x) => {
      const d = Math.round(((x - start) / px) * p.fps) / p.fps;
      if (k === "move") patch(a.id, { start: Math.max(0, a.start + d) });
      if (k === "right")
        patch(a.id, { duration: Math.max(0.1, a.duration + d) });
      if (k === "left") {
        const t = clamp(
          d,
          -Math.min(a.start, a.file ? a.offset : a.start),
          a.duration - 0.1,
        );
        patch(a.id, {
          start: a.start + t,
          duration: a.duration - t,
          offset: a.file ? a.offset + t : 0,
        });
      }
      if (k === "in") patch(a.id, { enter: clamp(a.enter + d, 0, a.duration) });
      if (k === "out") patch(a.id, { exit: clamp(a.exit - d, 0, a.duration) });
    });
    focus(a);
  }
  useEffect(() => {
    const el = scroll.current;
    if (el && sel) {
      const row = Array.from(el.querySelectorAll<HTMLElement>(".row")).find(
        (r) => r.dataset.id === sel,
      );
      if (
        row &&
        row.offsetTop + row.clientHeight > el.scrollTop + el.clientHeight
      )
        el.scrollTop = row.offsetTop + row.clientHeight - el.clientHeight;
    }
  }, [sel]);
  return (
    <section className="timeline">
      <div className="tools">
        <b>Timeline</b>
        <i />
        <Btn
          title="Split at playhead ⌘B"
          run={() => action("split")}
          disabled={!c}
        >
          <Scissors />
        </Btn>
        <Btn title="Duplicate ⌘D" run={() => action("duplicate")} disabled={!c}>
          <Copy />
        </Btn>
        <Btn title="Delete" run={() => action("delete")} disabled={!c && !cam}>
          <Trash2 />
        </Btn>
        <i />
        <Btn title="Add camera keyframe" run={() => addKey()}>
          <DiamondPlus />
        </Btn>
        <div className="stretch" />
        <Meter />
        <i />
        <Btn title="Shrink timeline" run={() => scale(clamp(px - 10, 16, 200))}>
          <Minus />
        </Btn>
        <input
          aria-label="Timeline scale"
          type="range"
          min="16"
          max="200"
          value={px}
          onChange={(e) => scale(+e.target.value)}
        />
        <Btn title="Expand timeline" run={() => scale(clamp(px + 10, 16, 200))}>
          <Plus />
        </Btn>
      </div>
      <div
        ref={scroll}
        className="tracks"
        onPointerMove={(e) => drag.current?.(e.clientX)}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <div className="lanes" style={{ width: 180 + length * px }}>
          <div className="head" style={{ left: 180 + time * px }} />
          <div className="row ruler">
            <div className="label">
              <small>LAYERS</small>
              <small>{p.fps} FPS</small>
            </div>
            <div
              className="lane"
              onPointerDown={scrub}
              style={{ backgroundSize: (px * step) / 5 + "px 5px" }}
            >
              {Array.from({ length: Math.ceil(length / step) }, (_, i) => (
                <small key={i} style={{ left: i * px * step }}>
                  {Math.floor((i * step) / 60)}:
                  {String((i * step) % 60).padStart(2, "0")}
                </small>
              ))}
            </div>
          </div>
          <div className="row">
            <button
              className="label cam"
              onClick={() => {
                switchTab("Camera");
                select("");
              }}
            >
              <Camera />
              Main camera
            </button>
            <div className="lane" onPointerDown={scrub}>
              <div className="camline" style={{ width: end * px }} />
              {p.camera.map((k) => (
                <button
                  key={k.id}
                  title={"Keyframe " + tc(k.time, p.fps)}
                  className={"key " + (sel === k.id ? "on" : "")}
                  style={{ left: k.time * px }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    switchTab("Camera");
                    select(k.id);
                    seek(k.time);
                  }}
                />
              ))}
            </div>
          </div>
          {[...p.clips].reverse().map((a) => {
            const Icon = trackIcon(a.kind);
            return (
              <div
                className={"row " + (sel === a.id ? "selected" : "")}
                data-id={a.id}
                key={a.id}
              >
                <div className="label">
                  <button onClick={() => focus(a)}>
                    <Icon />
                    <span>{a.name}</span>
                  </button>
                  <Btn
                    title={a.hidden ? "Show layer" : "Hide layer"}
                    run={() => patch(a.id, { hidden: !a.hidden })}
                  >
                    {a.hidden ? <EyeOff /> : <Eye />}
                  </Btn>
                </div>
                <div className="lane" onPointerDown={scrub}>
                  <div
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") focus(a);
                    }}
                    className={
                      "clip " +
                      (palette[a.kind as keyof typeof palette] ?? "teal")
                    }
                    onPointerDown={(e) => trim(e, a, "move")}
                    style={{
                      left: a.start * px,
                      width: Math.max(4, a.duration * px),
                      opacity: a.hidden ? 0.35 : 1,
                    }}
                  >
                    <div className="ramp" style={{ width: a.enter * px }} />
                    <Icon />
                    <span>
                      {a.kind === "Text" || a.kind === "Caption"
                        ? a.text
                        : a.name}
                    </span>
                    {["left", "right", "in", "out"].map((k) => (
                      <i
                        key={k}
                        title={
                          {
                            left: "Trim start",
                            right: "Trim end",
                            in: "Entrance duration",
                            out: "Exit duration",
                          }[k]
                        }
                        className={k}
                        style={
                          k === "in"
                            ? {
                                left: clamp(
                                  a.enter * px,
                                  9,
                                  a.duration * px - 10,
                                ),
                              }
                            : k === "out"
                              ? {
                                  right: clamp(
                                    a.exit * px,
                                    9,
                                    a.duration * px - 10,
                                  ),
                                }
                              : {}
                        }
                        onPointerDown={(e) => trim(e, a, k)}
                      />
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
          {!p.clips.length && (
            <p className="empty">
              Add text, draw a stroke or import media to start your timeline.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
