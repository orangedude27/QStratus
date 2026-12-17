import { existsSync, readFileSync, writeFileSync } from "node:fs"
import http from "node:http"
import { join } from "node:path"
import { tmpdir } from "node:os"

import { addGameToCatalog, getGameByAppId } from "./localStore.js"
import { isIgnoredSteamApp } from "./steamScanner.js"
import { fetchSteamDBMetadata } from "./steamdb.js"

const GAMES_FILE = join(tmpdir(), "games_to_download.json")
const autoClaimedAppIds = new Set<number>()

async function autoClaimCompleted(appids: number[]): Promise<void> {
  if (process.env.VITEST || process.env.NODE_ENV === "test") return
  for (const appid of appids) {
    if (autoClaimedAppIds.has(appid) || isIgnoredSteamApp(appid)) continue
    autoClaimedAppIds.add(appid)
    try {
      const existing = await getGameByAppId(appid)
      if (existing) continue
      const metadata = await fetchSteamDBMetadata(appid)
      if (isIgnoredSteamApp(appid, metadata?.title)) continue
      await addGameToCatalog(
        {
          appid,
          name: metadata?.title || `Game ${appid}`,
          installdir: "",
          sizeOnDisk: 0,
        },
        metadata || undefined,
      )
      console.log(`[Steam] Auto-claimed completed AppID ${appid} (${metadata?.title || "unknown"})`)
    } catch (err) {
      console.warn(`[Steam] Auto-claim failed for AppID ${appid}:`, err)
      autoClaimedAppIds.delete(appid)
    }
  }
}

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
  stage?: string
  waitingForGuard?: boolean
  currentAppId?: number
  logs?: string[]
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
    try {
      writeFileSync(GAMES_FILE, gamesJson, "utf-8")
    } catch {
      // Non-fatal; getDownloadStatus also falls back to inspecting container env
    }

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

function stripDockerLogHeaders(raw: string): string[] {
  // Docker multiplexed stream frames have an 8-byte header:
  // [stream_type(1), 0, 0, 0, size_be(4)] followed by payload.
  const buf = Buffer.from(raw, "binary")
  const chunks: Buffer[] = []
  let offset = 0
  let looksMultiplexed = buf.length >= 8 &&
    (buf[0] === 0 || buf[0] === 1 || buf[0] === 2) &&
    buf[1] === 0 && buf[2] === 0 && buf[3] === 0

  if (looksMultiplexed) {
    while (offset + 8 <= buf.length) {
      const size = buf.readUInt32BE(offset + 4)
      offset += 8
      if (offset + size > buf.length) {
        looksMultiplexed = false
        break
      }
      chunks.push(buf.subarray(offset, offset + size))
      offset += size
    }
  }

  const text = looksMultiplexed && chunks.length > 0
    ? Buffer.concat(chunks).toString("utf-8")
    : raw

  return text
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "").trimEnd())
    .filter((line) => line.trim().length > 0)
}

async function getContainerLogs(tail = 60): Promise<string[]> {
  try {
    const resp = await dockerRequest(
      `/containers/${getSteamcmdContainer()}/logs?stdout=true&stderr=true&tail=${tail}`,
    )
    if (!resp.ok) return []
    const raw = await resp.text()
    return stripDockerLogHeaders(raw)
  } catch {
    return []
  }
}

function parseSteamcmdLogs(lines: string[]): {
  stage?: string
  waitingForGuard: boolean
  progress?: number
  currentAppId?: number
  succeededAppIds: number[]
  failedAppIds: number[]
  lastError?: string
} {
  let stage: string | undefined
  let waitingForGuard = false
  let progress: number | undefined
  let currentAppId: number | undefined
  const succeeded = new Set<number>()
  const failed = new Set<number>()
  let lastError: string | undefined

  for (const line of lines) {
    const dlMatch = line.match(/=== Downloading AppID (\d+) ===/)
    if (dlMatch) {
      currentAppId = parseInt(dlMatch[1], 10)
      stage = `Downloading AppID ${currentAppId}...`
      progress = 0
      waitingForGuard = false
      continue
    }

    if (/retrying with Windows platform/i.test(line)) {
      stage = "Windows-only title — retrying with Windows platform..."
      progress = 0
      lastError = undefined
      if (currentAppId) failed.delete(currentAppId)
      continue
    }

    const updMatch = line.match(/\[\s*(\d+)%\]\s*Downloading update/i)
    if (updMatch) {
      stage = "Updating SteamCMD..."
      progress = Math.min(100, parseInt(updMatch[1], 10))
      continue
    }

    if (/Checking for available updates/i.test(line)) {
      stage = "Updating SteamCMD..."
      continue
    }

    if (/Logging in using username\/password|Logging in as /i.test(line)) {
      stage = "Logging into Steam..."
      continue
    }

    if (/Please confirm the login|Waiting for confirmation\.\.\.$|Two-factor code|Steam Guard/i.test(line)) {
      stage = "Waiting for Steam Guard approval..."
      waitingForGuard = true
      continue
    }

    if (/Waiting for confirmation\.\.\.OK|Waiting for user info\.\.\.OK|roaming config store loaded/i.test(line)) {
      waitingForGuard = false
      stage = "Authenticated — starting download..."
      continue
    }

    const stateMatch = line.match(/Update state \((0x[0-9a-f]+)\)\s+(\w+),\s+progress:\s*([\d.]+)/i)
    if (stateMatch) {
      const action = stateMatch[2].toLowerCase()
      const pct = Math.min(100, Math.round(parseFloat(stateMatch[3])))
      waitingForGuard = false
      progress = pct
      stage = action === "verifying"
        ? `Validating (${pct}%)`
        : action === "preallocating"
          ? `Preallocating (${pct}%)`
          : `Downloading (${pct}%)`
      continue
    }

    const okMatch = line.match(/Success! App '(\d+)' fully installed/i)
    if (okMatch) {
      const id = parseInt(okMatch[1], 10)
      succeeded.add(id)
      failed.delete(id)
      progress = 100
      stage = `Installed AppID ${id}`
      continue
    }

    const errMatch = line.match(/ERROR!\s+(.+)/)
    if (errMatch) {
      lastError = errMatch[1].trim()
      stage = "Download failed"
      waitingForGuard = false
      const appErr = line.match(/app '(\d+)'/i)
      if (appErr) failed.add(parseInt(appErr[1], 10))
      continue
    }
  }

  return {
    stage,
    waitingForGuard,
    progress,
    currentAppId,
    succeededAppIds: Array.from(succeeded),
    failedAppIds: Array.from(failed),
    lastError,
  }
}

export async function getDownloadStatus(): Promise<DownloadStatus> {
  const inspect = await getContainerInspect()
  let appids = getQueuedAppIds()

  // Fall back to container's GAMES env var if tmp file was cleared
  if (appids.length === 0 && inspect?.Config?.Env) {
    const gamesEnv = inspect.Config.Env.find((e) => e.startsWith("GAMES="))
    if (gamesEnv) {
      try {
        const parsed = JSON.parse(gamesEnv.slice("GAMES=".length))
        if (Array.isArray(parsed)) appids = parsed
      } catch {
        // ignore
      }
    }
  }

  if (appids.length === 0) {
    return { downloading: false, appids: [], completed: [], failed: [], progress: 0 }
  }

  if (!inspect) {
    return { downloading: false, appids, completed: [], failed: [], progress: 0 }
  }

  const status = inspect.State.Status
  const logs = await getContainerLogs(60)
  const parsed = parseSteamcmdLogs(logs)

  const completedSet = new Set<number>([
    ...checkCompletedGames(appids),
    ...parsed.succeededAppIds,
  ])
  const failedSet = new Set<number>([
    ...checkFailedGames(appids),
    ...parsed.failedAppIds,
  ])
  for (const id of completedSet) failedSet.delete(id)

  const completed = appids.filter((id) => completedSet.has(id))
  const failed = appids.filter((id) => failedSet.has(id))
  const tailLogs = logs.slice(-30)

  if (completed.length > 0) {
    void autoClaimCompleted(completed)
  }

  if (status === "exited" || status === "dead") {
    const stateErr = (inspect.State as Record<string, string>).Error || undefined
    return {
      downloading: false,
      appids,
      completed,
      failed,
      progress: failed.length > 0 && completed.length === 0 ? (parsed.progress ?? 0) : 100,
      stage: failed.length > 0 || parsed.lastError ? "Finished with errors" : "Complete",
      waitingForGuard: false,
      currentAppId: parsed.currentAppId,
      logs: tailLogs,
      error: parsed.lastError || stateErr,
    }
  }

  const total = appids.length
  const done = completed.length + failed.length
  const progress = parsed.progress !== undefined
    ? parsed.progress
    : (total > 0 ? Math.round((done / total) * 100) : 0)

  return {
    downloading: status === "running",
    appids,
    completed,
    failed,
    progress,
    stage: parsed.stage || "Starting SteamCMD...",
    waitingForGuard: parsed.waitingForGuard,
    currentAppId: parsed.currentAppId,
    logs: tailLogs,
    error: parsed.lastError,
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
        if (/"?StateFlags"?\s*=?\s*"[48]"/.test(content)) {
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