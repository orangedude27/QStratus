import { existsSync, readFileSync } from "node:fs"
import http from "node:http"
import { join } from "node:path"
import { tmpdir } from "node:os"

const GAMES_FILE = join(tmpdir(), "games_to_download.json")

// Environment-backed configuration is read lazily so tests (and runtime
// configuration changes) can adjust it without re-importing this module.
function getDockerSocket(): string {
  return process.env.DOCKER_SOCKET || "/var/run/docker.sock"
}

function getSteamcmdContainer(): string {
  return process.env.STEAMCMD_CONTAINER || "qstratus_steamcmd"
}

function getSteamcmdImage(): string {
  return process.env.STEAMCMD_IMAGE || "deploy-steamcmd"
}

function getSharedVolume(): string {
  return process.env.STEAM_DATA_VOLUME || "deploy_steam_data"
}

type DownloadResult = {
  success: boolean
  message: string
  appids: number[]
}

type DownloadStatus = {
  downloading: boolean
  appids: number[]
  completed: number[]
  failed: number[]
  progress: number
  error?: string
}

type DockerResponse = {
  status: number
  ok: boolean
  json: () => Promise<any>
  text: () => Promise<string>
}

/**
 * Perform a request against the Docker Engine API over the Unix socket
 * (/var/run/docker.sock by default). Uses node:http directly so requests
 * actually travel over the socket instead of a bogus http://localhost URL.
 */
function dockerRequest(
  path: string,
  options: {
    method?: string
    headers?: Record<string, string>
    body?: string
  } = {},
): Promise<DockerResponse> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath: getDockerSocket(),
        path,
        method: options.method ?? "GET",
        headers: {
          "Content-Type": "application/json",
          ...options.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on("data", (chunk: Buffer) => chunks.push(chunk))
        res.on("end", () => {
          const body = Buffer.concat(chunks).toString("utf-8")
          const status = res.statusCode ?? 500
          resolve({
            status,
            ok: status >= 200 && status < 300,
            json: async () => JSON.parse(body || "{}"),
            text: async () => body,
          })
        })
        res.on("error", reject)
      },
    )

    req.on("error", reject)
    req.end(options.body)
  })
}

async function removeContainer(): Promise<void> {
  try {
    const resp = await dockerRequest(
      `/containers/${getSteamcmdContainer()}?force=true`,
      { method: "DELETE" },
    )
    if (!resp.ok && resp.status !== 404) {
      console.warn(`Failed to remove container: ${resp.status}`)
    }
  } catch {
    // Container may not exist
  }
}

async function getContainerInspect(): Promise<{ State: { Status: string } } | null> {
  try {
    const resp = await dockerRequest(`/containers/${getSteamcmdContainer()}/json`)
    if (!resp.ok) return null
    return resp.json()
  } catch {
    return null
  }
}

export type DownloadOptions = {
  steamUser?: string
  steamPassword?: string
  steamGuardCode?: string
}

export async function triggerDownload(
  appids: number[],
  options: DownloadOptions = {},
): Promise<DownloadResult> {
  if (appids.length === 0) {
    return { success: false, message: "No AppIDs provided", appids: [] }
  }

  try {
    const gamesJson = JSON.stringify(appids)

    const steamUser = options.steamUser ?? process.env.STEAM_USER ?? ""
    const steamPassword = options.steamPassword ?? process.env.STEAM_PASSWORD ?? ""

    const env = [
      `GAMES=${gamesJson}`,
      `STEAM_USER=${steamUser}`,
      `STEAM_PASSWORD=${steamPassword}`,
    ]

    if (options.steamGuardCode) {
      env.push(`STEAM_GUARD_CODE=${options.steamGuardCode}`)
    }

    await removeContainer()

    const resp = await dockerRequest(`/containers/create?name=${getSteamcmdContainer()}`, {
      method: "POST",
      body: JSON.stringify({
        Image: getSteamcmdImage(),
        Env: env,
        HostConfig: {
          Binds: [
            `${getSharedVolume()}:/data/steam`,
            // Persist SteamCMD login / Steam Guard sessions between runs.
            `${process.env.STEAM_AUTH_VOLUME || "deploy_steam_auth"}:/root/.steam`,
            `${process.env.STEAM_AUTH_LOCAL_VOLUME || "deploy_steam_auth_local"}:/root/.local/share/Steam`,
          ],
          RestartPolicy: { Name: "no" },
        },
        AttachStdout: true,
        AttachStderr: true,
      }),
    })

    if (!resp.ok) {
      const err = await resp.text()
      console.error("Failed to create steamcmd container:", err)
      return { success: false, message: `Failed to create download container: ${err}`, appids }
    }

    const body = await resp.json()
    const containerId = body.Id

    const startResp = await dockerRequest(`/containers/${containerId}/start`, {
      method: "POST",
    })
    if (!startResp.ok) {
      console.error("Failed to start steamcmd container:", startResp.status)
      return { success: false, message: "Failed to start download container", appids }
    }

    return { success: true, message: "Download started", appids }
  } catch (err) {
    console.error("Error triggering download:", err)
    return { success: false, message: "Failed to trigger download", appids }
  }
}

export async function getDownloadStatus(): Promise<DownloadStatus> {
  const appids = getQueuedAppIds()
  if (appids.length === 0) {
    return { downloading: false, appids: [], completed: [], failed: [], progress: 0 }
  }

  const inspect = await getContainerInspect()
  if (!inspect) {
    return { downloading: false, appids, completed: [], failed: [], progress: 0 }
  }

  const status = inspect.State.Status
  const completed = checkCompletedGames(appids)
  const failed = checkFailedGames(appids)

  if (status === "exited" || status === "dead") {
    return {
      downloading: false,
      appids,
      completed,
      failed,
      progress: 100,
      error: (inspect.State as Record<string, string>).Error || undefined,
    }
  }

  const total = appids.length
  const done = completed.length + failed.length
  const progress = total > 0 ? Math.round((done / total) * 100) : 0

  return {
    downloading: status === "running",
    appids,
    completed,
    failed,
    progress,
  }
}

function getQueuedAppIds(): number[] {
  try {
    const data = readFileSync(GAMES_FILE, "utf-8")
    return JSON.parse(data)
  } catch {
    return []
  }
}

function checkCompletedGames(appids: number[]): number[] {
  const steamAppsDir = process.env.STEAM_DATA_PATH || "/data/steam/steamapps"
  const completed: number[] = []

  for (const appid of appids) {
    const manifestPath = join(steamAppsDir, `appmanifest_${appid}.acf`)
    if (existsSync(manifestPath)) {
      try {
        const content = readFileSync(manifestPath, "utf-8")
        if (/StateFlags\s*=\s*"[48]"/.test(content)) {
          completed.push(appid)
          continue
        }
        if (/AppState\s*=\s*1/.test(content)) {
          completed.push(appid)
          continue
        }
      } catch {
        // File exists but unreadable
      }
    }
  }

  return completed
}

function checkFailedGames(appids: number[]): number[] {
  const logsDir = process.env.STEAM_DATA_PATH ? join(process.env.STEAM_DATA_PATH, "logs") : "/data/steam/logs"
  const failed: number[] = []

  for (const appid of appids) {
    const errorFile = join(logsDir, `steamcmd_${appid}_error.log`)
    if (existsSync(errorFile)) {
      failed.push(appid)
    }
  }

  return failed
}