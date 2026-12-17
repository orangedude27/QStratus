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
    # Without an X11 WM on rootful Xwayland, fullscreen games can spawn inset
    # (e.g. 32,32 1856x1016). Auto-maximize & focus any mapped game window.
    WM_PID=""
    if [ -S /tmp/.X11-unix/X10 ] && command -v python3 >/dev/null 2>&1; then
        python3 - "$XW_DISPLAY" "$XW_GEOM" <<'PYEOF' &
import ctypes, sys, time
disp, geom = sys.argv[1].encode(), sys.argv[2]
tw, th = [int(v) for v in geom.split("x", 1)]
lib = ctypes.CDLL("libX11.so.6")
lib.XOpenDisplay.restype = ctypes.c_void_p; lib.XOpenDisplay.argtypes = [ctypes.c_char_p]
lib.XDefaultRootWindow.restype = ctypes.c_ulong; lib.XDefaultRootWindow.argtypes = [ctypes.c_void_p]
lib.XQueryTree.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.POINTER(ctypes.c_ulong), ctypes.POINTER(ctypes.c_ulong), ctypes.POINTER(ctypes.POINTER(ctypes.c_ulong)), ctypes.POINTER(ctypes.c_uint)]
lib.XMoveResizeWindow.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_int, ctypes.c_int, ctypes.c_uint, ctypes.c_uint]
lib.XRaiseWindow.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
lib.XSetInputFocus.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_int, ctypes.c_ulong]
lib.XFree.argtypes = [ctypes.c_void_p]
lib.XFlush.argtypes = [ctypes.c_void_p]
class XWA(ctypes.Structure):
    _fields_ = [("x", ctypes.c_int), ("y", ctypes.c_int), ("w", ctypes.c_int), ("h", ctypes.c_int),
                ("bw", ctypes.c_int), ("depth", ctypes.c_int), ("visual", ctypes.c_void_p), ("root", ctypes.c_ulong),
                ("cls", ctypes.c_int), ("bg", ctypes.c_int), ("wg", ctypes.c_int), ("bs", ctypes.c_int),
                ("bp", ctypes.c_ulong), ("bpx", ctypes.c_ulong), ("su", ctypes.c_int), ("cm", ctypes.c_ulong),
                ("mi", ctypes.c_int), ("map_state", ctypes.c_int), ("aem", ctypes.c_long), ("yem", ctypes.c_long),
                ("dnpm", ctypes.c_long), ("or_", ctypes.c_int), ("scr", ctypes.c_void_p)]
lib.XGetWindowAttributes.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.POINTER(XWA)]
lib.XFetchName.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.POINTER(ctypes.c_char_p)]
lib.XInternAtom.restype = ctypes.c_ulong; lib.XInternAtom.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_int]
lib.XGetWindowProperty.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_ulong, ctypes.c_long, ctypes.c_long, ctypes.c_int, ctypes.c_ulong, ctypes.POINTER(ctypes.c_ulong), ctypes.POINTER(ctypes.c_int), ctypes.POINTER(ctypes.c_ulong), ctypes.POINTER(ctypes.c_ulong), ctypes.POINTER(ctypes.c_void_p)]
d = lib.XOpenDisplay(disp)
if not d:
    sys.exit(0)
root = lib.XDefaultRootWindow(d)
steam_game = lib.XInternAtom(d, b"STEAM_GAME", 0)
while True:
    r = ctypes.c_ulong(); p = ctypes.c_ulong(); ch = ctypes.POINTER(ctypes.c_ulong)(); n = ctypes.c_uint()
    if lib.XQueryTree(d, root, ctypes.byref(r), ctypes.byref(p), ctypes.byref(ch), ctypes.byref(n)):
        for i in range(n.value):
            w = ch[i]; a = XWA()
            if not lib.XGetWindowAttributes(d, w, ctypes.byref(a)) or a.map_state != 2 or a.or_:
                continue
            if a.w < 400 or a.h < 300:
                continue
            at = ctypes.c_ulong(); af = ctypes.c_int(); ni = ctypes.c_ulong(); ba = ctypes.c_ulong(); prop = ctypes.c_void_p()
            is_game = False
            if lib.XGetWindowProperty(d, w, steam_game, 0, 1, 0, 0, ctypes.byref(at), ctypes.byref(af), ctypes.byref(ni), ctypes.byref(ba), ctypes.byref(prop)) == 0 and ni.value > 0:
                is_game = True
            if prop.value:
                lib.XFree(prop)
            if not is_game:
                nm = ctypes.c_char_p()
                if lib.XFetchName(d, w, ctypes.byref(nm)) and nm.value:
                    s = nm.value.decode("utf-8", "ignore").lower()
                    if s and "steam" not in s:
                        is_game = True
                    lib.XFree(ctypes.cast(nm, ctypes.c_void_p))
            if is_game and (a.x != 0 or a.y != 0 or a.w != tw or a.h != th):
                lib.XMoveResizeWindow(d, w, 0, 0, tw, th)
                lib.XRaiseWindow(d, w)
                lib.XSetInputFocus(d, w, 1, 0)
                lib.XFlush(d)
        if ch:
            lib.XFree(ch)
    time.sleep(0.5)
PYEOF
        WM_PID=$!
        trap 'kill "$WM_PID" "$XW_PID" 2>/dev/null || true' EXIT INT TERM
    fi
    # Suppress the Steam library/friends UI once signed in (still syncs Steam Cloud
    # and runs Proton/SteamLinuxRuntime). If no saved account exists (or if
    # STRATUSD_STEAM_SHOW_UI=1), show the normal window for QR sign-in / settings.
    STEAM_ARGS="-cef-disable-gpu -cef-disable-gpu-compositing -nochatui -nofriendsui"
    if [ "${STRATUSD_STEAM_SHOW_UI:-0}" != "1" ] \
        && grep -q '"AccountName"' /home/steamuser/.local/share/Steam/config/loginusers.vdf 2>/dev/null; then
        STEAM_ARGS="$STEAM_ARGS -silent"
    fi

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
        dbus-run-session -- steam $STEAM_ARGS -applaunch "$APPID"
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
