#!/bin/bash
set -eu
# Avoid embedding the local account's home directory in native diagnostics.
export RUSTFLAGS="${RUSTFLAGS:-} --remap-path-prefix=$HOME=/build"
export CFLAGS="${CFLAGS:-} -ffile-prefix-map=$HOME=/build"
export CXXFLAGS="${CXXFLAGS:-} -ffile-prefix-map=$HOME=/build"
export OBJCFLAGS="${OBJCFLAGS:-} -ffile-prefix-map=$HOME=/build"
npm run tauri build -- --bundles app
bash scripts/dmg.sh
