import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createInterface } from "node:readline";
import assert from "node:assert/strict";
const bin = process.argv[2];
if (!bin) throw Error("Pass the installed vity executable path");
const root = mkdtempSync(join(tmpdir(), "VityStudio test "));
const run = (name, args = {}) => {
  const raw = execFileSync(bin, [name, JSON.stringify(args)], {
    encoding: "utf8",
    timeout: 180000,
  });
  const value = JSON.parse(raw);
  console.log("PASS", name);
  return value;
};
const state = run("state", { compact: true });
assert(
  !state.recording && !state.export && state.transcription < 0,
  "Run with an idle editor",
);
const server = spawn(bin, ["mcp"], { stdio: ["pipe", "pipe", "inherit"] });
const iter = createInterface({ input: server.stdout })[Symbol.asyncIterator]();
let counter = 0;
async function rpc(method, params = {}) {
  const id = ++counter;
  server.stdin.write(
    JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n",
  );
  const reply = JSON.parse((await iter.next()).value);
  assert.equal(reply.id, id);
  assert(!reply.error, JSON.stringify(reply.error));
  assert(!reply.result.isError, JSON.stringify(reply.result.content));
  return reply.result;
}
const tool = async (name, args = {}) =>
  JSON.parse(
    (await rpc("tools/call", { name, arguments: args })).content[0].text,
  );
try {
  const init = await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "smoke", version: "1" },
  });
  assert.equal(init.protocolVersion, "2025-06-18");
  server.stdin.write(
    '{"jsonrpc":"2.0","method":"notifications/initialized"}\n',
  );
  const tools = (await rpc("tools/list")).tools;
  assert.deepEqual(
    tools,
    JSON.parse(execFileSync(bin, ["tools"], { encoding: "utf8" })),
  );
  console.log("PASS stdio handshake, schemas:", tools.length);
  const p = await tool("new_project", {
    settings: { name: "Launch notes", resolution: "720p", fps: 24 },
  });
  assert.equal(p.active.layers, 0);
  const invalid = await rpcRaw("batch", {
    edits: [
      { name: "add_clip", args: { kind: "Text" } },
      { name: "add_clip", args: { kind: "Shape", values: { duration: -1 } } },
    ],
  });
  assert(invalid.isError);
  assert.equal((await tool("state", { compact: true })).active.layers, 0);
  console.log("PASS invalid batch left project intact", p.active.id);
  const batch = run("batch", {
    projectId: p.active.id,
    edits: [
      {
        name: "add_clip",
        args: {
          kind: "Text",
          values: {
            text: "A trip to the Moon",
            y: 125,
            duration: 4.2,
            size: 68,
            font: "Baskerville",
          },
        },
      },
      { name: "add_camera", args: { time: 0 } },
      { name: "add_camera", args: { time: 4, values: { zoom: 1.07 } } },
    ],
  });
  const [title, first, last] = batch.result.ids;
  const stale = await rpcRaw("remove_clip", {
    id: title,
    ifModified: p.active.modified,
  });
  assert(stale.isError);
  assert.equal((await tool("state")).project.clips[0].id, title);
  run("update_clip", { id: title, values: { bold: true } });
  run("update_camera", { id: last, values: { zoom: 1.1 } });
  run("remove_camera", { id: first });
  run("undo");
  run("redo");
  run("undo");
  run("add_camera", { time: 2 });
  const dup = run("duplicate_clip", { id: title }).selection;
  const right = run("split_clip", { id: dup, time: 6 }).selection;
  run("move_clip", { id: right, index: 0 });
  run("remove_clip", { id: right });
  run("remove_clip", { id: dup });
  const m = run("add_clip", { kind: "Milestones" }).selection;
  run("auto_pan", { id: m });
  run("undo");
  run("remove_clip", { id: m });
  assert(run("props", { query: "rocket" }).some((p) => p.name === "rocket"));
  const prop = run("add_prop", { name: "rocket", start: 0 }).selection;
  run("update_clip", { id: prop, values: { duration: 4.2 } });
  const sound = run("effects")[0];
  run("add_effect", { name: sound.name, start: 0 });
  run("workspace", { tab: "Graphics", zoom: 1, selection: title });
  run("transport", { time: 1.75, playing: false });
  run("project_update", { values: { grain: false } });
  const ai = run("engines");
  const path = join(root, "narration.aiff");
  execFileSync("/usr/bin/say", [
    "-o",
    path,
    "The moon revolves around the Earth. This is a test of local subtitles.",
  ]);
  const audio = run("import_media", { path, start: 0 }).selection;
  if (ai.cohere) {
    const tiny = run("transcribe", { id: audio, engine: "whisper" });
    assert(tiny.result.length > 0);
    console.log(
      "PASS Whisper",
      tiny.result.map((c) => c.text),
    );
    run("undo");
    assert.equal(
      (await tool("state")).project.clips.filter((c) => c.kind === "Caption")
        .length,
      0,
    );
  }
  const result = await tool("transcribe", {
    id: audio,
    engine: ai.cohere ? "cohere" : "whisper",
  });
  assert(result.result.length > 0);
  console.log(
    "PASS MCP transcription",
    ai,
    result.result.map((c) => [c.text, c.times.length]),
  );
  run("save");
  const backup = join(root, "studio.vboard");
  run("backup", { path: backup });
  assert(statSync(backup).size > 1000);
  const restored = run("restore", { path: backup });
  console.log("Restored copy", restored.active.id);
  assert.notEqual(p.active.id, restored.active.id);
  assert(run("projects").some((item) => item.id === restored.active.id));
  const png = join(root, "view.png");
  await tool("frame", { path: png, time: 2 });
  assert(statSync(png).size > 1000);
  for (const [resolution, width] of [
    ["720p", 1280],
    ["4K", 3840],
  ]) {
    const movie = join(root, `clip-${resolution}.mp4`);
    await tool("export", { path: movie, resolution });
    assert(statSync(movie).size > 1000);
    const streams = JSON.parse(
      execFileSync(
        join(bin, "../ffprobe"),
        [
          "-v",
          "error",
          "-show_entries",
          "stream=codec_name,width,height,duration",
          "-of",
          "json",
          movie,
        ],
        { encoding: "utf8" },
      ),
    ).streams;
    const video = streams.find((s) => s.codec_name === "h264");
    const sound = streams.find((s) => s.codec_name === "aac");
    assert.equal(video.width, width);
    assert(
      Math.abs(
        Number(video.duration) - Math.ceil(restored.active.duration * 24) / 24,
      ) < 0.001,
    );
    assert(
      Math.abs(Number(video.duration) - Number(sound.duration)) < 0.024,
      "Audio and video should match within one AAC packet",
    );
    console.log(
      "PASS MCP H.264 + AAC",
      resolution,
      video.duration,
      sound.duration,
      root,
    );
  }
  const dupFile = await rpcRaw("frame", { time: 1, path: png });
  assert(dupFile.isError);
  const conflict = await rpcRaw("remove_clip", {
    id: title,
    projectId: p.active.id,
  });
  assert(conflict.isError);
  console.log("PASS existing output and stale project refused");
  async function rpcRaw(name, args) {
    const id = ++counter;
    server.stdin.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name, arguments: args },
      }) + "\n",
    );
    return JSON.parse((await iter.next()).value).result;
  }
} finally {
  server.stdin.end();
  run("open_project", { id: state.active.id });
}
