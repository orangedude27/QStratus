import { readdir, readFile, stat } from "fs/promises"
import path from "path"

let _steamLibraryPath =
  process.env.STEAM_LIBRARY_PATH || "/data/steam/steamapps"

export function setSteamLibraryPath(path: string): void {
  _steamLibraryPath = path
}

function getSteamLibraryPath(): string {
  return _steamLibraryPath
}

export type DiscoveredGame = {
  appid: number
  name: string
  installdir: string
  sizeOnDisk: number
  lastUpdated: number
  stateFlags: number
}

export function parseAcfFile(content: string): DiscoveredGame | null {
  const result: Record<string, string> = {}

  const lines = content.split("\n")
  for (const line of lines) {
    const trimmed = line.trim().replace(/\r$/, "")
    const match = trimmed.match(/^"(\w+)"\s+"(.+)"$/)
    if (match) {
      result[match[1]] = match[2]
    }
  }

  const appid = parseInt(result.appid || "0", 10)
  if (!appid || isNaN(appid)) {
    return null
  }

  const sizeOnDisk = parseInt(result.SizeOnDisk || "0", 10)
  const lastUpdated = parseInt(result.LastUpdated || "0", 10)
  const stateFlags = parseInt(result.StateFlags || "0", 10)

  return {
    appid,
    name: result.Name || `Unknown Game (${appid})`,
    installdir: result.installdir || "",
    sizeOnDisk,
    lastUpdated,
    stateFlags,
  }
}

export const IGNORED_STEAM_APPIDS = new Set([
  228980,  // Steamworks Common Redistributables
  1070560, // Steam Linux Runtime
  1391110, // Steam Linux Runtime - Soldier
  1628350, // Steam Linux Runtime - Sniper
  1493710, // Proton Experimental
  1887720, // Proton 7.0
  2348590, // Proton 8.0
  2805730, // Proton 9.0
  4183110, // Steam Linux Runtime 4
])

const IGNORED_STEAM_NAME_RE =
  /^(Steam Linux Runtime|Steamworks Common Redistributables|Proton\b)/i

export function isIgnoredSteamApp(appid: number, name?: string): boolean {
  if (IGNORED_STEAM_APPIDS.has(appid)) return true
  if (name && IGNORED_STEAM_NAME_RE.test(name.trim())) return true
  return false
}

export async function scanSteamLibrary(): Promise<DiscoveredGame[]> {
  try {
    const files = await readdir(getSteamLibraryPath())
    const manifestFiles = files.filter((f) =>
      f.startsWith("appmanifest_") && f.endsWith(".acf"),
    )

    const games: DiscoveredGame[] = []

    for (const file of manifestFiles) {
      try {
        const filePath = path.join(getSteamLibraryPath(), file)
        const content = await readFile(filePath, "utf8")
        const game = parseAcfFile(content)

        if (game && game.stateFlags === 4 && !isIgnoredSteamApp(game.appid, game.name)) {
          games.push(game)
        }
      } catch (err) {
        console.warn(`Failed to parse ${file}:`, err)
      }
    }

    return games
  } catch (err) {
    console.error("Failed to scan Steam library:", err)
    return []
  }
}

export async function getInstalledGamePath(
  installdir: string,
): Promise<string | null> {
  const commonPath = path.join(getSteamLibraryPath(), "common", installdir)
  try {
    await stat(commonPath)
    return commonPath
  } catch {
    return null
  }
}
