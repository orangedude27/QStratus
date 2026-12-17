#!/bin/sh
#
# steam-launcher.sh <appid> — launch a Steam-installed game (native Linux or Windows via Wine)
#
# Resolves installdir from /data/steam/steamapps/appmanifest_<appid>.acf, spawns
# a per-session Xwayland :10 attached to WAYLAND_DISPLAY=stratus so stratusd's
# Wayland proxy captures hardware-rendered NVIDIA frames, and runs either the
# native Linux binary or the primary Windows .exe via Wine.

set -u

APPID="${1:-}"
if [ -z "$APPID" ]; then
    echo "steam-launcher: usage: steam-launcher.sh <appid>" >&2
    exit 1
fi

STEAM_APPS="/data/steam/steamapps"
MANIFEST="${STEAM_APPS}/appmanifest_${APPID}.acf"
GAME_DIR=""

if [ -f "$MANIFEST" ]; then
    INSTALL_DIR=$(sed -n 's/^[[:space:]]*"installdir"[[:space:]]*"\([^"]*\)".*/\1/ip' "$MANIFEST" | head -n 1)
    if [ -n "$INSTALL_DIR" ] && [ -d "${STEAM_APPS}/common/${INSTALL_DIR}" ]; then
        GAME_DIR="${STEAM_APPS}/common/${INSTALL_DIR}"
    fi
fi

if [ -z "$GAME_DIR" ] && [ -d "${STEAM_APPS}/common/${APPID}" ]; then
    GAME_DIR="${STEAM_APPS}/common/${APPID}"
fi

if [ -z "$GAME_DIR" ]; then
    echo "steam-launcher: could not locate install directory for AppID ${APPID}" >&2
    exit 1
fi

# Special-case Factorio Steam build via dedicated launcher if present
if [ "$APPID" = "427520" ] && [ -x /opt/stratusd/scripts/factorio-launcher.sh ]; then
    exec /opt/stratusd/scripts/factorio-launcher.sh
fi

cd "$GAME_DIR" || exit 1

# Find main executable: prefer native Linux binary (ELF), then Windows .exe
NATIVE_BIN=""
for candidate in \
    "${GAME_DIR}"/*.x86_64 \
    "${GAME_DIR}"/bin/x64/* \
    "${GAME_DIR}/start.sh" \
    "${GAME_DIR}/run.sh"
do
    if [ -f "$candidate" ] && [ -x "$candidate" ]; then
        NATIVE_BIN="$candidate"
        break
    fi
done

WIN_EXE=""
if [ -z "$NATIVE_BIN" ]; then
    # Pick the largest top-level .exe (or depth <= 2) excluding redist/crash/uninstall helpers
    WIN_EXE=$(find "$GAME_DIR" -maxdepth 2 -type f -iname '*.exe' \
        ! -path '*/_CommonRedist/*' \
        ! -iname 'unins*' \
        ! -iname 'UnityCrashHandler*' \
        ! -iname 'vc_redist*' \
        ! -iname 'DXSETUP*' \
        ! -iname 'dotnet*' \
        ! -iname 'crashreport*' \
        -printf '%s %p\n' 2>/dev/null | sort -rn | head -n 1 | cut -d' ' -f2-)
fi

if [ -z "$NATIVE_BIN" ] && [ -z "$WIN_EXE" ]; then
    echo "steam-launcher: no executable found in ${GAME_DIR} for AppID ${APPID}" >&2
    exit 1
fi

# Start per-session Xwayland :10 attached to WAYLAND_DISPLAY=stratus for GPU capture
XW_DISPLAY=":10"
XW_GEOM="${STRATUS_DIMENSIONS:-1920x1080}"
rm -f /tmp/.X10-lock /tmp/.X11-unix/X10
XW_PID=""
if [ -n "${WAYLAND_DISPLAY:-}" ] && command -v Xwayland >/dev/null 2>&1; then
    Xwayland "$XW_DISPLAY" -geometry "$XW_GEOM" -noreset -nolisten tcp &
    XW_PID=$!
    trap 'kill "$XW_PID" 2>/dev/null || true' EXIT INT TERM
    i=0
    while [ "$i" -lt 50 ] && [ ! -S /tmp/.X11-unix/X10 ]; do
        i=$((i + 1))
        sleep 0.1
    done
    if [ -S /tmp/.X11-unix/X10 ]; then
        export DISPLAY="$XW_DISPLAY"
    fi
fi

export SteamAppId="$APPID"
export SteamGameId="$APPID"
export __GLX_VENDOR_LIBRARY_NAME=nvidia
export __EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/10_nvidia.json

if [ -n "$NATIVE_BIN" ]; then
    echo "steam-launcher: launching native binary ${NATIVE_BIN}" >&2
    if [ ! -f "$(dirname "$NATIVE_BIN")/steam_appid.txt" ] && [ -w "$(dirname "$NATIVE_BIN")" ]; then
        echo "$APPID" > "$(dirname "$NATIVE_BIN")/steam_appid.txt"
    fi
    env -u WAYLAND_DISPLAY SDL_VIDEODRIVER=x11 "$NATIVE_BIN"
else
    echo "steam-launcher: launching Windows exe via Wine: ${WIN_EXE}" >&2
    export WINEPREFIX="${WINEPREFIX:-/root/.wine}"
    export WINEDEBUG="${WINEDEBUG:--all}"
    export LD_LIBRARY_PATH="/usr/lib/x86_64-linux-gnu:${LD_LIBRARY_PATH:-}"
    cd "$(dirname "$WIN_EXE")" || exit 1
    if [ ! -f "steam_appid.txt" ] && [ -w "." ]; then
        echo "$APPID" > "steam_appid.txt"
    fi
    wineserver -k 2>/dev/null || true
    # Unset WAYLAND_DISPLAY so Wine uses winex11.drv on Xwayland :10 (with NVIDIA OpenGL)
    env -u WAYLAND_DISPLAY wine "$WIN_EXE"
fi
