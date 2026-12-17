#!/bin/bash
set -e

STEAM_DIR="${STEAM_DIR:-/data/steam}"
STEAM_APPS="${STEAM_DIR}/steamapps"
GAMES_JSON="${GAMES:-[]}"

echo "=== SteamCMD Worker ==="
echo "User: ${STEAM_USER:-anonymous}"
echo "Install dir: ${STEAM_DIR}"
echo "Games to download: $(echo "$GAMES_JSON" | jq 'length')"

# Optional Steam Guard 2FA code passed from UI
GUARD_ARGS=()
if [ -n "${STEAM_GUARD_CODE:-}" ]; then
    GUARD_ARGS=(+set_steam_guard_code "$STEAM_GUARD_CODE")
fi

# Login
if [ -n "${STEAM_USER:-}" ] && [ -n "${STEAM_PASSWORD:-}" ]; then
    echo "Logging in as $STEAM_USER..."
    steamcmd \
        "${GUARD_ARGS[@]}" \
        +login "$STEAM_USER" "$STEAM_PASSWORD" \
        +quit || {
        echo "ERROR: Steam login failed"
        exit 1
    }
elif [ -n "${STEAM_USER:-}" ]; then
    echo "Logging in as $STEAM_USER (cached session)..."
    steamcmd \
        "${GUARD_ARGS[@]}" \
        +login "$STEAM_USER" \
        +quit || {
        echo "ERROR: Steam login failed"
        exit 1
    }
else
    echo "Logging in as anonymous..."
    steamcmd +login anonymous +quit
fi

# Ensure steamapps directory exists
mkdir -p "$STEAM_APPS"

# Download each game
GAME_COUNT=$(echo "$GAMES_JSON" | jq 'length')
if [ "$GAME_COUNT" -eq 0 ]; then
    echo "No games specified. Exiting."
    exit 0
fi

for i in $(seq 0 $((GAME_COUNT - 1))); do
    APPID=$(echo "$GAMES_JSON" | jq -r ".[$i]")
    echo ""
    echo "=== Downloading AppID $APPID ==="
    
    LOGIN_ARGS=(+login anonymous)
    if [ -n "${STEAM_USER:-}" ] && [ -n "${STEAM_PASSWORD:-}" ]; then
        LOGIN_ARGS=(+login "$STEAM_USER" "$STEAM_PASSWORD")
    elif [ -n "${STEAM_USER:-}" ]; then
        LOGIN_ARGS=(+login "$STEAM_USER")
    fi

    steamcmd \
        "${GUARD_ARGS[@]}" \
        +force_install_dir "$STEAM_DIR" \
        "${LOGIN_ARGS[@]}" \
        +app_update "$APPID" validate \
        +quit
    
    if [ $? -ne 0 ]; then
        echo "WARNING: Failed to download AppID $APPID, continuing..."
    fi
done

echo ""
echo "=== All downloads complete ==="
