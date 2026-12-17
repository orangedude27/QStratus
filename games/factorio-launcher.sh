#!/bin/sh
#
# factorio-launcher.sh — launch Factorio inside the stratusd container
#
# Locates the Factorio binary in the following order:
#   1. $FACTORIO_BIN (if set and executable)
#   2. /games/factorio-client/bin/x64/factorio (standalone tarball mount)
#   3. /data/steam/steamapps/common/Factorio/bin/x64/factorio (Steam mount)
#
# Launches with SDL_VIDEODRIVER=wayland, falling back to SDL_VIDEODRIVER=x11
# (XWayland) if the Wayland launch fails immediately. Passes
# --window-size $STRATUS_DIMENSIONS when the env var is set.

set -u

BIN=""

# 1. Explicit override
if [ -n "${FACTORIO_BIN:-}" ] && [ -x "$FACTORIO_BIN" ]; then
    BIN="$FACTORIO_BIN"
fi

# 2. Standalone Linux install (tarball) mount, 3. Steam library mount
for candidate in \
    /games/factorio/bin/x64/factorio \
    /games/factorio-client/bin/x64/factorio \
    /data/steam/steamapps/common/Factorio/bin/x64/factorio
do
    if [ -z "$BIN" ] && [ -x "$candidate" ]; then
        BIN="$candidate"
    fi
done

if [ -z "$BIN" ]; then
    echo "factorio-launcher: no Factorio binary found (set \$FACTORIO_BIN or mount a Factorio install)" >&2
    exit 1
fi

# Writable data/config dir (since /games is mounted read-only)
WRITE_DIR=""
for d in /data/factorio /data/steam/factorio-data /tmp/factorio-data; do
    if mkdir -p "$d" 2>/dev/null && [ -w "$d" ]; then
        WRITE_DIR="$d"
        break
    fi
done
CONFIG_FILE="$WRITE_DIR/config.ini"
if [ ! -f "$CONFIG_FILE" ]; then
    cat > "$CONFIG_FILE" << EOF
[path]
read-data=__PATH__executable__/../../data
write-data=$WRITE_DIR
EOF
fi

# Optional window size from the streaming session
ARGS="--config $CONFIG_FILE"
if [ -n "${STRATUS_DIMENSIONS:-}" ]; then
    ARGS="$ARGS --window-size ${STRATUS_DIMENSIONS}"
fi

cd "$(dirname "$BIN")" || exit 1

# On NVIDIA, SDL's native Wayland backend can fall back to llvmpipe (CPU),
# whereas X11/GLX uses the GTX/RTX GPU directly. Spawn a per-session Xwayland
# connected to WAYLAND_DISPLAY=stratus so stratusd's Wayland proxy captures
# every hardware-rendered frame and forwards pointer/keyboard input.
if [ -n "${WAYLAND_DISPLAY:-}" ] && command -v Xwayland >/dev/null 2>&1 && \
   [ -f /usr/lib/x86_64-linux-gnu/gbm/nvidia-drm_gbm.so ]; then
    XW_DISPLAY=":10"
    XW_GEOM="${STRATUS_DIMENSIONS:-1920x1080}"
    rm -f /tmp/.X10-lock /tmp/.X11-unix/X10
    Xwayland "$XW_DISPLAY" -geometry "$XW_GEOM" -noreset -nolisten tcp &
    XW_PID=$!
    trap 'kill "$XW_PID" 2>/dev/null || true' EXIT INT TERM

    i=0
    while [ "$i" -lt 50 ] && [ ! -S /tmp/.X11-unix/X10 ]; do
        i=$((i + 1))
        sleep 0.1
    done

    if [ -S /tmp/.X11-unix/X10 ]; then
        # Steam build checks steam_appid.txt / SteamAppId to skip SteamAPI_RestartAppIfNecessary
        if [ ! -f "$(dirname "$BIN")/steam_appid.txt" ] && [ -w "$(dirname "$BIN")" ]; then
            echo 427520 > "$(dirname "$BIN")/steam_appid.txt"
        fi
        env -u WAYLAND_DISPLAY \
            SteamAppId=427520 SteamGameId=427520 \
            SDL_VIDEODRIVER=x11 DISPLAY="$XW_DISPLAY" \
            __GLX_VENDOR_LIBRARY_NAME=nvidia \
            __EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/10_nvidia.json \
            "$BIN" $ARGS
        rc=$?
        kill "$XW_PID" 2>/dev/null || true
        exit $rc
    fi
    echo "factorio-launcher: Xwayland failed to start, falling back to Wayland" >&2
    kill "$XW_PID" 2>/dev/null || true
fi

# Try native Wayland first (non-NVIDIA or fallback)
if [ -n "${WAYLAND_DISPLAY:-}" ]; then
    SDL_VIDEODRIVER=wayland "$BIN" $ARGS &
    pid=$!
    sleep 2
    if kill -0 "$pid" 2>/dev/null; then
        wait "$pid"
        exit $?
    fi
    # Wayland launch died immediately; fall back to X11 (XWayland)
    echo "factorio-launcher: Wayland launch failed, falling back to X11" >&2
fi

SDL_VIDEODRIVER=x11 DISPLAY="${DISPLAY:-:0}" "$BIN" $ARGS &
pid=$!
wait "$pid"
exit $?