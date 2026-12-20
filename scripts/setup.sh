#!/bin/bash
set -eu
mkdir -p src-tauri/bin src-tauri/resources
bash scripts/media.sh
bash scripts/agent.sh
model=src-tauri/resources/ggml-tiny.bin
if [ ! -f "$model" ]; then curl -fL --retry 2 -o "$model.part" https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin && mv "$model.part" "$model"; fi
echo "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21  $model" | shasum -a 256 -c -
node scripts/catalog.mjs
