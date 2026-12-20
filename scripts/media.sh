#!/bin/bash
set -eu
mkdir -p src-tauri/bin src-tauri/resources .build-tools/media
(
 cd .build-tools/media
 src=ffmpeg-8.1.1.tar.xz
 if [ ! -f "$src" ]; then curl -fL --retry 2 "https://ffmpeg.org/releases/$src" -o "$src"; fi
 echo "b6863adde98898f42602017462871b5f6333e65aec803fdd7a6308639c52edf3  $src" | shasum -a 256 -c -
 if [ ! -f ffmpeg-8.1.1/ffmpeg ] || [ ! -f ffmpeg-8.1.1/ffprobe ]; then
   tar -xf "$src"
   cd ffmpeg-8.1.1
   export MACOSX_DEPLOYMENT_TARGET=14.2
   ./configure --disable-autodetect --disable-network --disable-doc --disable-debug --disable-ffplay --disable-avdevice --enable-videotoolbox --enable-audiotoolbox --disable-x86asm
   make -j10 ffmpeg ffprobe
 fi
)
for b in ffmpeg ffprobe; do
 cp .build-tools/media/ffmpeg-8.1.1/"$b" src-tauri/bin/"$b"-aarch64-apple-darwin
done
cp .build-tools/media/ffmpeg-8.1.1/COPYING.LGPLv2.1 src-tauri/resources/FFmpeg-LGPL.txt
if [ ! -f .build-tools/uv-wheel/bin/uv ]; then uv pip install --target .build-tools/uv-wheel uv==0.11.7; fi
cp .build-tools/uv-wheel/bin/uv src-tauri/bin/uv-aarch64-apple-darwin
cp .build-tools/uv-wheel/uv-0.11.7.dist-info/licenses/LICENSE-MIT src-tauri/resources/uv-LICENSE.txt
