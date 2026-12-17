/*
 * Steam game launcher module
 *
 * Handles launching Steam games and manages the game catalog for Steam vs
 * non-Steam games.
 *
 * If a native Linux binary is available for the game (e.g. the Factorio
 * standalone/Steam Linux build), it is executed directly with the Wayland SDL
 * video driver so the Steam GUI client is not required. Otherwise the game is
 * launched through the Steam client (headless mode) with Proton environment
 * variables set up (STEAM_COMPAT_DATA_PATH).
 *
 * All launches are NON-BLOCKING: steam_launch_game() forks/execs the game
 * process and immediately returns the child PID, so session_start() returns
 * right away and session_poll() monitors the PID with waitpid() just like
 * non-Steam games.
 */

#define _GNU_SOURCE

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <fcntl.h>
#include <sys/wait.h>
#include <time.h>

#include "steam_launcher.h"

#define MAX_GAMES_CATALOG 64
#define STEAM_CMD_MAX 512

static game_entry_t games_catalog[MAX_GAMES_CATALOG];
static int game_count = 0;
static int steam_client_pid = 0;

int steam_register_game(const char *id, const char *title, game_source_t source, int appid, const char *installdir) {
    if (game_count >= MAX_GAMES_CATALOG) {
        fprintf(stderr, "[SteamLauncher] Game catalog full (%d games)\n", MAX_GAMES_CATALOG);
        return -1;
    }

    game_entry_t *entry = &games_catalog[game_count];
    strncpy(entry->id, id, 36);
    entry->id[36] = '\0';
    strncpy(entry->title, title, 127);
    entry->title[127] = '\0';
    entry->source = source;
    entry->appid = appid;
    if (installdir) {
        strncpy(entry->installdir, installdir, 255);
        entry->installdir[255] = '\0';
    } else {
        entry->installdir[0] = '\0';
    }

    game_count++;
    return 0;
}

game_entry_t *steam_find_game_by_id(const char *id) {
    for (int i = 0; i < game_count; i++) {
        if (strcmp(games_catalog[i].id, id) == 0) {
            return &games_catalog[i];
        }
    }
    return NULL;
}

int steam_get_game_count(void) {
    return game_count;
}

int steam_is_running(void) {
    if (steam_client_pid == 0) return 0;
    return kill(steam_client_pid, 0) == 0;
}

/*
 * Look for a native Linux binary for the given Steam appid under the Steam
 * library path
 *
 * Writes the absolute binary path to out (if found) and returns 1, else
 * returns 0. Games without a known native Linux build always return 0 and
 * fall back to launching via the Steam client with Proton.
 */
static int steam_find_native_binary(int appid, const char *steam_path, char *out, size_t out_len) {
    const char *rel_path = NULL;

    switch (appid) {
    case 427520: // Factorio ships a native Linux x64 binary
        rel_path = "Factorio/bin/x64/factorio";
        break;
    default:
        return 0;
    }

    snprintf(out, out_len, "%s/%s", steam_path, rel_path);
    if (access(out, X_OK) == 0)
        return 1;

    return 0;
}

/*
 * Launch a Steam game
 *
 * Forks/execs the game process (native Linux binary if available, otherwise
 * the Steam client with Proton env vars) and returns the child PID without
 * waiting for it to exit. Returns -1 on fork/exec setup failure.
 */
int steam_launch_game(int appid, const char *steam_path, const char *steam_prefix) {
    char exe_path[512];
    int pid;

    if (steam_path == NULL)
        steam_path = "/data/steam/steamapps/common";

    int native = steam_find_native_binary(appid, steam_path, exe_path, sizeof(exe_path));

    fprintf(stderr, "[SteamLauncher] Launching Steam game AppID %d %s\n", appid,
            native ? exe_path : "via Steam client (Proton)");

    pid = fork();
    if (pid < 0) {
        perror("[SteamLauncher] fork");
        return -1;
    }

    if (pid == 0) {
        // Child process
        setpgid(getpid(), 0);

        // The game runs on the stratus Wayland compositor
        if (setenv("WAYLAND_DISPLAY", "stratus", 1) < 0) {
            perror("[SteamLauncher] setenv");
            _exit(1);
        }

        // Redirect output to null unless debugging
        if (getenv("STRATUSD_GAME_DEBUG") == NULL) {
            int devnull = open("/dev/null", O_WRONLY, 0);
            if (devnull >= 0) {
                dup2(devnull, 1);
                dup2(devnull, 2);
                close(devnull);
            }
        }

        char appid_str[16];
        snprintf(appid_str, sizeof(appid_str), "%d", appid);

        if (native) {
            // Native Linux build: exec directly, no Steam client needed
            setenv("SDL_VIDEODRIVER", "wayland", 1);
            execl(exe_path, exe_path, NULL);
            perror("[SteamLauncher] exec native binary");
            _exit(1);
        }

        // Proton launch via Steam client (headless)
        if (steam_prefix) {
            // STEAM_COMPAT_DATA_PATH is the compatdata dir that contains pfx/
            setenv("STEAM_COMPAT_DATA_PATH", steam_prefix, 1);
        }
        setenv("STEAM_COMPAT_APP_ID", appid_str, 1);
        setenv("PROTON_LOG", "1", 1);

        execlp("steam", "steam", "-no-browser", "-silent",
               "-applaunch", appid_str, NULL);
        perror("[SteamLauncher] execlp steam");
        _exit(1);
    }

    // Parent process: do NOT block. Track the PID so steam_stop() can clean
    // up, and let session_poll() wait on it with WNOHANG.
    steam_client_pid = pid;
    fprintf(stderr, "[SteamLauncher] Steam game PID: %d\n", pid);

    return pid;
}

void steam_stop(void) {
    if (steam_client_pid > 0) {
        fprintf(stderr, "[SteamLauncher] Stopping Steam client (PID %d)\n", steam_client_pid);
        kill(steam_client_pid, SIGTERM);
        usleep(500000);
        int status;
        int result = waitpid(steam_client_pid, &status, WNOHANG);
        if (result == 0) {
            kill(steam_client_pid, SIGKILL);
            waitpid(steam_client_pid, &status, 0);
        }
        steam_client_pid = 0;
    }
}