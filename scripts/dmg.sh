#!/bin/bash
set -eu
mkdir -p release
swift -module-cache-path "$PWD/.build-tools/SwiftCache" scripts/installer.swift
file=release/VityStudio-0.2.1-arm64.dmg
PYTHONPATH="$PWD/.build-tools/disk" .build-tools/disk/bin/dmgbuild -s scripts/dmg-settings.py VityStudio "$file"
hdiutil verify "$file"
(cd release && shasum -a 256 "$(basename "$file")") > "$file.sha256"
