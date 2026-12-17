#!/bin/sh
#
# steam-launcher.sh <appid> — launch a Steam-installed game via the real Steam
# client (for Steam Cloud sync & Proton) on a per-session Xwayland :10 attached
# to WAYLAND_DISPLAY=stratus, so stratusd captures GPU-rendered frames.
#
# Falls back to direct Wine (virtual desktop) / native execution only if the
# Steam client binary is unavailable or explicitly bypassed via STRATUSD_NO_STEAM=1.

set -u

APPID="${1:-}"
if [ -z "$APPID" ]; then
    echo "steam-launcher: usage: steam-launcher.sh <appid>" >&2
    exit 1
fi

STEAM_APPS="/data/steam/steamapps"
MANIFEST="${STEAM_APPS}/appmanifest_${APPID}.acf"

# Start per-session Xwayland :10 attached to WAYLAND_DISPLAY=stratus for GPU capture
XW_DISPLAY=":10"
XW_GEOM="${STRATUS_DIMENSIONS:-1920x1080}"
rm -f /tmp/.X10-lock /tmp/.X11-unix/X10
XW_PID=""
if [ -n "${WAYLAND_DISPLAY:-}" ] && command -v Xwayland >/dev/null 2>&1; then
    Xwayland "$XW_DISPLAY" -ac -geometry "$XW_GEOM" -noreset -nolisten tcp &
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

# Primary path: real Steam client (as non-root steamuser) for Steam Cloud sync + Proton
if [ "${STRATUSD_NO_STEAM:-0}" != "1" ] && command -v steam >/dev/null 2>&1 && id steamuser >/dev/null 2>&1; then
    echo "steam-launcher: launching AppID ${APPID} via Steam client (Steam Cloud enabled)" >&2

    # Ensure steamuser owns/shares the persisted Steam data, auth, and Factorio saves
    mkdir -p /home/steamuser/.local/share/Steam /data/steam/steamapps/common /data/factorio
    ln -sfn /data/steam/steamapps /home/steamuser/.local/share/Steam/steamapps
    if [ -L /home/steamuser/.factorio ]; then
        rm -f /home/steamuser/.factorio
    fi
    mkdir -p /home/steamuser/.factorio
    if ! mountpoint -q /home/steamuser/.factorio 2>/dev/null; then
        mount --bind /data/factorio /home/steamuser/.factorio 2>/dev/null || true
    fi
    if [ -d /root/.local/share/Steam/config ] && [ ! -d /home/steamuser/.local/share/Steam/config ]; then
        cp -a /root/.local/share/Steam/config /home/steamuser/.local/share/Steam/
    fi
    chown -R steamuser:steamuser /home/steamuser /data/factorio 2>/dev/null || true
    find /data/steam ! -user steamuser -exec chown steamuser:steamuser {} + 2>/dev/null || true
    chmod -R a+rX /tmp/stratus-runtime 2>/dev/null || true
    chmod 777 /tmp/stratus-runtime 2>/dev/null || true
    chmod 666 /dev/dri/renderD* /dev/dri/card* 2>/dev/null || true

    # Wait for the Steam client + game process (keep launcher alive while game runs)
    sudo -u steamuser env \
        -u WAYLAND_DISPLAY \
        -u DBUS_SESSION_BUS_ADDRESS \
        HOME=/home/steamuser \
        USER=steamuser \
        DISPLAY="${DISPLAY:-:10}" \
        XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/tmp/stratus-runtime}" \
        __GLX_VENDOR_LIBRARY_NAME=nvidia \
        __EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/10_nvidia.json \
        __GL_SYNC_TO_VBLANK=0 \
        vblank_mode=0 \
        PRESSURE_VESSEL_FILESYSTEMS_RW=/data/factorio \
        LD_LIBRARY_PATH="/usr/lib/x86_64-linux-gnu:${LD_LIBRARY_PATH:-}" \
        dbus-run-session -- steam -cef-disable-gpu -cef-disable-gpu-compositing -applaunch "$APPID"
    exit $?
fi

# Fallback path: direct native / Wine virtual desktop
GAME_DIR=""
if [ -f "$MANIFEST" ]; then
    INSTALL_DIR=$(sed -n 's/^[[:space:]]*"installdir"[[:space:]]*"\([^"]*\)".*/\1/ip' "$MANIFEST" | head -n 1)
    if [ -n "$INSTALL_DIR" ] && [ -d "${STEAM_APPS}/common/${INSTALL_DIR}" ]; then
        GAME_DIR="${STEAM_APPS}/common/${INSTALL_DIR}"
    fi
fi

if [ -z "$GAME_DIR" ]; then
    echo "steam-launcher: could not locate install directory for AppID ${APPID}" >&2
    exit 1
fi

cd "$GAME_DIR" || exit 1
WIN_EXE=$(find "$GAME_DIR" -maxdepth 2 -type f -iname '*.exe' \
    ! -path '*/_CommonRedist/*' \
    ! -iname 'unins*' \
    ! -iname 'UnityCrashHandler*' \
    ! -iname 'vc_redist*' \
    ! -iname 'DXSETUP*' \
    -printf '%s %p\n' 2>/dev/null | sort -rn | head -n 1 | cut -d' ' -f2-)

if [ -n "$WIN_EXE" ]; then
    export WINEPREFIX="${WINEPREFIX:-/root/.wine}"
    export WINEDEBUG="${WINEDEBUG:--all}"
    export LD_LIBRARY_PATH="/usr/lib/x86_64-linux-gnu:${LD_LIBRARY_PATH:-}"
    export __GLX_VENDOR_LIBRARY_NAME=nvidia
    export __EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/10_nvidia.json
    cd "$(dirname "$WIN_EXE")" || exit 1
    wineserver -k 2>/dev/null || true
    exec env -u WAYLAND_DISPLAY wine explorer "/desktop=game,${XW_GEOM}" "$WIN_EXE"
fi

echo "steam-launcher: no launcher available for AppID ${APPID}" >&2
exit 1
