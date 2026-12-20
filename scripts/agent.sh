#!/bin/bash
set -eu
node scripts/agent.mjs
cargo build --locked --release --manifest-path agent/Cargo.toml
mkdir -p src-tauri/bin src-tauri/resources/vitystudio/agents
cp agent/target/release/vity src-tauri/bin/vity-aarch64-apple-darwin
cp skills/vitystudio/SKILL.md src-tauri/resources/vitystudio/
cp skills/vitystudio/agents/openai.yaml src-tauri/resources/vitystudio/agents/
