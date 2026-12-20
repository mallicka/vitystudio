# VityStudio

VityStudio is a local video and motion graphics editor for Apple silicon. Animate a whiteboard, layer video and sound, move the camera, transcribe speech and render an MP4. The desktop app includes a command-line client, a stdio MCP server and an [agent skill](skills/vitystudio/SKILL.md). All three work on the project you see in the editor.

[Download VityStudio 0.2.1 for Apple silicon](https://github.com/mallicka/vitystudio/releases/download/v0.2.1/VityStudio-0.2.1-arm64.dmg) · [Release notes and checksum](https://github.com/mallicka/vitystudio/releases/tag/v0.2.1)

## Install on macOS 14.2 or later

Open the DMG, drag VityStudio to Applications, then launch the copy. Close other versions first. This build is ad hoc signed and has no Apple notarization. Gatekeeper may block a downloaded copy. The build instructions below let you compile it locally.

## Edit a movie

- Start with the lunar field guide or choose **Projects** (⌘O) for templates and backups. ⌘N creates a blank project.
- Import files with ⌘I. Drag canvas objects to position them, drag corners to resize them and select a layer to edit its properties. On the timeline, drag clip edges to trim or round handles to adjust entrances and exits.
- Space plays or pauses. Arrows step a frame. Shift plus an arrow steps a second. ⌘B splits, ⌘D duplicates, Delete removes and ⌘Z undoes.
- Use **Camera** for pan, zoom, rotation and blur. Captions stay fixed to the screen. Export with ⌘E at 720p, 1080p or 4K with H.264 video and a 48 kHz AAC mix when audio is present.
- Projects and copied media live in `~/Library/Application Support/studio.vity.mac/`. A VityStudio `.vboard` backup includes project data and local media. Restoring creates a new project. Use trusted local media and archives.

## Choose a transcription engine

Import a clip with speech and open **Captions**. Whisper Tiny is bundled and works offline. To try [Cohere Transcribe 2 Nano](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano), select it in the engine menu and choose **Install Cohere Nano**. The one-time setup downloads a private Python runtime, dependencies and 912 MB of model weights. Allow several GB of free disk space. Setup verifies the weights against a pinned SHA-256 digest. Audio processing runs locally without an API key.

Cohere offers automatic language detection, 14 language choices, clean or verbatim text and word timing. Split recordings longer than an hour. Review the timings and edit caption text before export.

## Automate the live editor

The CLI starts the app when needed. It connects to the first compatible running instance via a Unix socket restricted to your macOS account. Local processes running as you can operate the editor. Connect only trusted agents. Review their access to media, project text, microphone capture and export locations. Recording requires macOS microphone access.

```sh
V=/Applications/VityStudio.app/Contents/MacOS/vity
"$V" help
"$V" state '{"compact":true}'
"$V" help add_clip
"$V" tools
```

For a self-contained example, create a fresh project and render into a new directory.

```sh
out=$(mktemp -d)
"$V" new_project '{"settings":{"name":"Orbit","resolution":"720p","fps":24}}'
"$V" add_clip '{"kind":"Text","values":{"text":"Into orbit","duration":4,"y":165,"intro":"Rise"}}'
"$V" add_prop '{"name":"rocket","start":0}'
"$V" frame "{\"time\":2,\"path\":\"$out/preview.png\"}"
"$V" export "{\"path\":\"$out/orbit.mp4\"}"
echo "$out"
```

All 35 tools share schemas across CLI and MCP. Pass a JSON object, `@file.json` or `-` for stdin. Use `state` to discover layer IDs. Pass `projectId` and `ifModified` from `active.id` and `active.modified` on edits to reject stale changes. Use `batch` for one undoable group. Output files require unused absolute paths. A second CLI call can poll `state` or `cancel` a long export or transcription.

```sh
"$V" engines
"$V" install_cohere
"$V" help transcribe
```

### Connect an agent

For Codex, run the following once after installing the app. Restart the agent to discover the skill and server.

```sh
V=/Applications/VityStudio.app/Contents/MacOS/vity
"$V" install-skill
codex mcp add vitystudio -- "$V" mcp
```

The default skill location is `$CODEX_HOME/skills/vitystudio` or `~/.codex/skills/vitystudio`. An optional parent skills directory can be passed to `install-skill`. Existing skills are preserved. For other stdio clients run `"$V" mcp-config` to print the JSON configuration for the actual installed path.

## Build from source

Use an arm64 Mac with Xcode Command Line Tools, stable Rust, Node.js 24 or newer and uv. The setup script builds FFmpeg and FFprobe from source, downloads Whisper Tiny, creates the SQLite icon catalog and compiles the CLI with schemas generated from the editor commands.

```sh
npm ci
uv pip install --target .build-tools cmake
export PATH="$PWD/.build-tools/cmake/data/bin:$PATH"
export CMAKE_POLICY_VERSION_MINIMUM=3.5
bash scripts/setup.sh
npm run tauri dev
```

The Vite page alone has no native services. For a release, stop the development app and run these commands in the same shell.

```sh
npm test
cargo test --locked --manifest-path agent/Cargo.toml
cargo test --locked --manifest-path src-tauri/Cargo.toml
uv pip install --target .build-tools/disk dmgbuild==2.0.0
bash scripts/release.sh
```

Run `node scripts/test-agent.mjs /Applications/VityStudio.app/Contents/MacOS/vity` to exercise the packaged CLI and MCP server with synthesized narration. It creates two test projects, checks a PNG and an MP4, and reopens the original project. It uses Cohere when installed and Whisper otherwise.

The app uses Tauri 2, React, TypeScript, Rust, SQLite, WebGL and Canvas. See [third-party notices](src-tauri/resources/THIRD-PARTY.txt) and [media build instructions](scripts/media.sh). The release includes the corresponding unmodified FFmpeg 8.1.1 source archive.
