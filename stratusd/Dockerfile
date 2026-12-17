FROM archlinux:base@sha256:41533ff3bb032b592d715e3b9cb77853bb2135778af096eb618cec6e80eac08c

ENV LANG=C.UTF-8

RUN printf '\n[multilib]\nInclude = /etc/pacman.d/mirrorlist\n' >> /etc/pacman.conf \
    && pacman -Syu --noconfirm --needed \
    base-devel \
    cmake \
    curl \
    git \
    cjson \
    libdrm \
    libglvnd \
    libevdev \
    expat \
    icu \
    lm_sensors \
    opus \
    pipewire \
    pipewire-alsa \
    pipewire-pulse \
    wireplumber \
    dbus \
    sway \
    xorg-xwayland \
    libinput \
    sdl2 \
    pkgconf \
    ffmpeg \
    wine \
    mesa \
    alsa-lib \
    steam \
    lib32-libglvnd \
    lib32-mesa \
    lib32-pipewire \
    lib32-alsa-plugins \
    ttf-liberation \
    sudo \
    && useradd -m -G video,audio steamuser \
    && echo 'steamuser ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/steamuser \
    && rm -rf /var/cache/pacman/pkg/*

WORKDIR /opt/stratusd

COPY CMakeLists.txt main.c version.h.in ./
COPY cmake ./cmake
COPY Common ./Common
COPY Capture ./Capture
COPY CapturePw ./CapturePw
COPY Encode ./Encode
COPY Input ./Input
COPY SideCar ./SideCar
COPY Transport ./Transport
COPY libs ./libs

RUN cmake -DCMAKE_BUILD_TYPE=Release -B ./build \
    && cmake --build ./build -j"$(nproc)"

# Install Proton (latest stable by default)
ARG PROTON_VERSION=latest
COPY scripts/install-proton.sh /tmp/install-proton.sh
RUN chmod +x /tmp/install-proton.sh && \
    PROTON_VERSION=${PROTON_VERSION} bash /tmp/install-proton.sh

# Container runtime scripts: headless Sway + PipeWire entrypoint and
# per-game launcher fallbacks (e.g. /opt/stratusd/scripts/factorio-launcher.sh)
COPY scripts/entrypoint.sh scripts/factorio-launcher.sh scripts/steam-launcher.sh /opt/stratusd/scripts/
RUN chmod +x /opt/stratusd/scripts/entrypoint.sh \
    /opt/stratusd/scripts/factorio-launcher.sh \
    /opt/stratusd/scripts/steam-launcher.sh

# Initialize Wine prefix for non-Steam games
RUN mkdir -p /root/.wine \
    && WINEPREFIX=/root/.wine wineboot --init 2>/dev/null || true

# Default game directory can be overridden from docker compose.
ENV STRATUSD_GAME_DIR=/games
ENV STRATUSD_STEAM_PATH=/data/steam/steamapps/common
ENV STRATUSD_STEAM_PREFIX=/data/steam/userdata
ENV PROTON_VERSION=${PROTON_VERSION}

CMD ["/opt/stratusd/scripts/entrypoint.sh"]
