#!/usr/bin/env bash
# Start Autumn Yard on the NVIDIA GPU (laptops with Intel + NVIDIA graphics).
# Plain Chromium here renders WebGL on the Intel GPU (renderD128) or even on the CPU
# (SwiftShader); with ANGLE's Vulkan backend it picks the RTX 4060.
set -e
cd "$(dirname "$0")"
PORT=5199
URL="http://localhost:$PORT/"
if ! curl -s -o /dev/null "$URL"; then
  [ -d node_modules ] || npm install
  (npx vite --port $PORT --strictPort >"${TMPDIR:-/tmp}/autumn-yard-vite.log" 2>&1 &)
  for i in $(seq 1 50); do curl -s -o /dev/null "$URL" && break; sleep 0.2; done
fi
export __NV_PRIME_RENDER_OFFLOAD=1 __GLX_VENDOR_LIBRARY_NAME=nvidia __VK_LAYER_NV_optimus=NVIDIA_only
# Chromium's native Wayland mode crashes with the Vulkan backend ("--ozone-platform=wayland is
# not compatible with Vulkan"), so run it through XWayland. `./play.sh gl` uses OpenGL instead.
if [ "$1" = "gl" ]; then
  export __EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/10_nvidia.json
  FLAGS=(--ozone-platform=x11 --use-angle=gl --ignore-gpu-blocklist --no-first-run --app="$URL")
else
  FLAGS=(--ozone-platform=x11 --use-angle=vulkan --ignore-gpu-blocklist --no-first-run --app="$URL")
fi
for b in google-chrome google-chrome-stable chromium chromium-browser; do
  path=$(command -v "$b" || true)
  [ -n "$path" ] || continue
  # A separate profile starts a separate browser process, so the GPU flags apply even if
  # your normal browser is already open. Snap Chromium may only write under ~/snap/chromium.
  if [[ "$path" == /snap/* ]]; then PROFILE="$HOME/snap/chromium/common/autumn-yard"; else PROFILE="$HOME/.config/autumn-yard-browser"; fi
  mkdir -p "$PROFILE"
  # A game browser left running from last time (window closed but process still alive) would
  # swallow the new launch without its GPU flags and keep the GPU busy. Close it first.
  if pgrep -f "user-data-dir=$PROFILE" >/dev/null; then
    echo "Closing a leftover game browser..."
    pkill -f "user-data-dir=$PROFILE"; sleep 2; pkill -9 -f "user-data-dir=$PROFILE" 2>/dev/null || true
  fi
  "$b" --user-data-dir="$PROFILE" "${FLAGS[@]}" 2>/dev/null
  # make sure nothing keeps running after the window is closed
  pkill -f "user-data-dir=$PROFILE" 2>/dev/null || true
  exit 0
done
exec firefox --new-window "$URL"
