#!/bin/bash
set -u

STEAM_DIR="${STEAM_DIR:-/data/steam}"
STEAM_APPS="${STEAM_DIR}/steamapps"
GAMES_JSON="${GAMES:-[]}"

echo "=== SteamCMD Worker ==="
echo "User: ${STEAM_USER:-anonymous}"
echo "Install dir: ${STEAM_DIR}"
GAME_COUNT=$(echo "$GAMES_JSON" | jq 'length')
echo "Games to download: ${GAME_COUNT}"

mkdir -p "$STEAM_APPS/common"

# Symlink SteamCMD's default steamapps directory to the shared volume so
# Steam natively places every game in /data/steam/steamapps/common/<installdir>
# without mixing files in /data/steam root (avoids +force_install_dir quirks).
mkdir -p /root/.local/share/Steam
if [ -d /root/.local/share/Steam/steamapps ] && [ ! -L /root/.local/share/Steam/steamapps ]; then
    cp -rn /root/.local/share/Steam/steamapps/. "$STEAM_APPS/" 2>/dev/null || true
    rm -rf /root/.local/share/Steam/steamapps
fi
ln -sfn "$STEAM_APPS" /root/.local/share/Steam/steamapps

if [ "$GAME_COUNT" -eq 0 ]; then
    echo "No games specified. Exiting."
    exit 0
fi

GUARD_ARGS=()
if [ -n "${STEAM_GUARD_CODE:-}" ]; then
    GUARD_ARGS=(+set_steam_guard_code "$STEAM_GUARD_CODE")
fi

LOGIN_ARGS=(+login anonymous)
if [ -n "${STEAM_USER:-}" ] && [ -n "${STEAM_PASSWORD:-}" ]; then
    LOGIN_ARGS=(+login "$STEAM_USER" "$STEAM_PASSWORD")
elif [ -n "${STEAM_USER:-}" ]; then
    LOGIN_ARGS=(+login "$STEAM_USER")
fi

HAS_FAILURE=0

for i in $(seq 0 $((GAME_COUNT - 1))); do
    APPID=$(echo "$GAMES_JSON" | jq -r ".[$i]")
    echo ""
    echo "=== Downloading AppID $APPID ==="

    LOG_FILE="/tmp/steamcmd_${APPID}.log"
    rm -f "$LOG_FILE"

    # Try native Linux build first (single steamcmd call so Steam Guard is only requested once)
    steamcmd \
        "${GUARD_ARGS[@]}" \
        "${LOGIN_ARGS[@]}" \
        +app_update "$APPID" validate \
        +quit 2>&1 | tee "$LOG_FILE"
    RC=${PIPESTATUS[0]}

    # Guard code is single-use; clear after first attempt
    GUARD_ARGS=()

    # If the game is Windows-only, automatically retry with forced Windows platform
    if [ "$RC" -ne 0 ] && grep -qi "Invalid platform" "$LOG_FILE"; then
        echo ""
        echo "=== AppID $APPID is Windows-only; retrying with Windows platform (for Wine/Proton) ==="
        rm -f "$LOG_FILE"
        steamcmd \
            +@sSteamCmdForcePlatformType windows \
            "${LOGIN_ARGS[@]}" \
            +app_update "$APPID" validate \
            +quit 2>&1 | tee "$LOG_FILE"
        RC=${PIPESTATUS[0]}
    fi

    if [ "$RC" -ne 0 ]; then
        echo "WARNING: Failed to download AppID $APPID (exit code $RC)"
        HAS_FAILURE=1
    fi
done

echo ""
if [ "$HAS_FAILURE" -ne 0 ]; then
    echo "=== Downloads finished with errors ==="
    exit 1
fi
echo "=== All downloads complete ==="
