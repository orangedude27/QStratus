#!/bin/sh
#
# stratusd container entrypoint
#
# Starts a headless Sway compositor with PipeWire audio support, then execs
# the stratusd daemon. Everything runs as a single container process tree:
#
#   dbus-daemon -> pipewire/pipewire-pulse/wireplumber -> sway -> stratusd

set -u

# --- XDG runtime directory -------------------------------------------------
export XDG_RUNTIME_DIR=/tmp/stratus-runtime
mkdir -p "$XDG_RUNTIME_DIR"
chmod 700 "$XDG_RUNTIME_DIR"

# --- D-Bus machine-id & session bus -----------------------------------------
dbus-uuidgen --ensure=/etc/machine-id 2>/dev/null || true
mkdir -p /var/lib/dbus
dbus-uuidgen --ensure=/var/lib/dbus/machine-id 2>/dev/null || true
dbus-daemon --session --address="unix:path=$XDG_RUNTIME_DIR/bus" \
    >/dev/null 2>&1 &
export DBUS_SESSION_BUS_ADDRESS="unix:path=$XDG_RUNTIME_DIR/bus"

# --- PipeWire audio ---------------------------------------------------------
pipewire &
pipewire-pulse &
wireplumber &

# --- NVIDIA GBM bridge (Ubuntu host -> Arch container lib path) -------------
SWAY_RENDER_ENV="WLR_RENDERER=pixman"
if [ -f /usr/lib/x86_64-linux-gnu/gbm/nvidia-drm_gbm.so ]; then
    mkdir -p /usr/lib/gbm
    ln -sf /usr/lib/x86_64-linux-gnu/gbm/nvidia-drm_gbm.so /usr/lib/gbm/nvidia-drm_gbm.so
    export GBM_BACKENDS_PATH=/usr/lib/x86_64-linux-gnu/gbm
    export __GLX_VENDOR_LIBRARY_NAME=nvidia
    SWAY_RENDER_ENV="WLR_RENDERER=gles2 GBM_BACKEND=nvidia-drm WLR_RENDER_DRM_DEVICE=/dev/dri/renderD128"
    echo "entrypoint: NVIDIA GBM detected, enabling GLES2 hardware rendering"
fi

# --- Headless Sway compositor -----------------------------------------------
cat > /tmp/sway.conf << 'EOF'
output HEADLESS-1 resolution 1920x1080
default_border none
xwayland enable
focus_follows_mouse yes
seat seat0 attach *
seat seat0 hide_cursor 0
for_window [app_id=".*"] focus
EOF

env WLR_BACKENDS=headless $SWAY_RENDER_ENV WLR_NO_HARDWARE_CURSORS=1 sway -c /tmp/sway.conf &
SWAY_PID=$!

# --- Wait for the Wayland socket (up to 15s) --------------------------------
WAYLAND_SOCKET=""
i=0
while [ "$i" -lt 150 ]; do
    if [ -S "$XDG_RUNTIME_DIR/wayland-1" ]; then
        WAYLAND_SOCKET="wayland-1"
        break
    fi
    if [ -S "$XDG_RUNTIME_DIR/wayland-0" ]; then
        WAYLAND_SOCKET="wayland-0"
        break
    fi
    if ! kill -0 "$SWAY_PID" 2>/dev/null; then
        echo "entrypoint: sway exited unexpectedly" >&2
        break
    fi
    i=$((i + 1))
    sleep 0.1
done

if [ -n "$WAYLAND_SOCKET" ]; then
    export WAYLAND_DISPLAY="$WAYLAND_SOCKET"
    echo "entrypoint: sway up on WAYLAND_DISPLAY=$WAYLAND_SOCKET"
else
    echo "entrypoint: warning - no Wayland socket found after 15s" >&2
fi

# Export DISPLAY if XWayland is up
if [ -S "/tmp/.X11-unix/X0" ]; then
    export DISPLAY=:0
fi

# --- Hand over to stratusd ---------------------------------------------------
exec /opt/stratusd/build/stratusd "$@"