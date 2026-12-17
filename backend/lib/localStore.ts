import { access, mkdir, readFile, writeFile } from "fs/promises"
import path from "path"
import { randomUUID } from "crypto"

import { validateStoreData, validateUserRecord, validateGameRecord } from "./storeValidation.js"

export type UserRole = "admin" | "user"

export type UserPreferences = {
  fps?: number // e.g. 30 | 60
  bitrateMbps?: number // e.g. 2..50
  pointerLockDefault?: boolean
  muteAudio?: boolean
  showHud?: boolean
}

export type UserSteamConfig = {
  username?: string
  passwordEncrypted?: string
  steamId?: string
  apiKeyEncrypted?: string
}

export type UserRecord = {
  UserID: string
  Username: string
  Email: string
  AuthProvider: "google" | "local"
  PasswordHash?: string
  Role?: UserRole
  Preferences?: UserPreferences
  Steam?: UserSteamConfig
  CreatedAt?: string
}

export type GameRecord = {
  GameID: string
  appid?: number
  source: "steam" | "non-steam" | "manual" | "seed"
  installdir?: string
  developer: string
  genres: string[]
  lDescript: string
  s3: string[]
  sDescript: string
  title: string
}

type StoreData = {
  users: UserRecord[]
  games: GameRecord[]
}

const defaultDataFilePath = path.resolve(process.cwd(), "storage", "store.json")
const defaultSeedGamesPath = path.resolve(process.cwd(), "data", "games.json")

function getDataFilePath(): string {
  return process.env.DATA_FILE || defaultDataFilePath
}

function getSeedGamesPath(): string {
  return process.env.SEED_GAMES_FILE || defaultSeedGamesPath
}

let storeData: StoreData | null = null
let writeQueue = Promise.resolve()

const pathExists = async (target: string) => {
  try {
    await access(target)
    return true
  } catch {
    return false
  }
}

const readSeedGames = async (): Promise<GameRecord[]> => {
  if (!(await pathExists(getSeedGamesPath()))) {
    return []
  }

  try {
    const content = await readFile(getSeedGamesPath(), "utf8")
    const parsed = JSON.parse(content)
    if (!Array.isArray(parsed)) {
      return []
    }

    return parsed.filter((g) => typeof g?.GameID === "string").map((g) => ({ ...g, source: "seed" as const }))
  } catch {
    return []
  }
}

const persist = async () => {
  if (!storeData) {
    return
  }

  const dir = path.dirname(getDataFilePath())
  await mkdir(dir, { recursive: true })

  // Serialize writes to avoid store corruption during concurrent requests.
  writeQueue = writeQueue.then(async () => {
    try {
      await writeFile(getDataFilePath(), JSON.stringify(storeData, null, 2), "utf8")
    } catch (err) {
      console.error("Failed to persist store:", err)
    }
  })

  await writeQueue
}

const ensureLoaded = async () => {
  if (storeData) {
    return
  }

  const dir = path.dirname(getDataFilePath())
  await mkdir(dir, { recursive: true })

  if (!(await pathExists(getDataFilePath()))) {
    storeData = {
      users: [],
      games: await readSeedGames(),
    }
    await persist()
    return
  }

  const raw = await readFile(getDataFilePath(), "utf8")
  let parsed: Partial<StoreData>

  try {
    parsed = JSON.parse(raw) as Partial<StoreData>
  } catch {
    console.error("Failed to parse store.json, creating fresh store")
    storeData = {
      users: [],
      games: await readSeedGames(),
    }
    await persist()
    return
  }

  const validationResult = validateStoreData(parsed)
  if (!validationResult.valid) {
    console.error("Store validation failed, attempting recovery:")
    for (const error of validationResult.errors) {
      console.error(`  - ${error}`)
    }

    storeData = {
      users: Array.isArray(parsed.users) ? parsed.users.filter((u) => {
        const result = validateUserRecord(u)
        if (!result.valid) {
          console.error(`  Skipping invalid user: ${result.errors.join(", ")}`)
          return false
        }
        return true
      }) : [],
      games: Array.isArray(parsed.games) ? parsed.games.filter((g) => {
        const result = validateGameRecord(g)
        if (!result.valid) {
          console.error(`  Skipping invalid game: ${result.errors.join(", ")}`)
          return false
        }
        return true
      }) : [],
    }

    await persist()
    return
  }

  storeData = {
    users: Array.isArray(parsed.users) ? parsed.users : [],
    games: Array.isArray(parsed.games) ? parsed.games : [],
  }
}

export const getAllGames = async (): Promise<GameRecord[]> => {
  await ensureLoaded()
  return [...storeData!.games]
}

export const getGameById = async (gameId: string): Promise<GameRecord | undefined> => {
  await ensureLoaded()
  return storeData!.games.find((game) => game.GameID === gameId)
}

export const getUserById = async (id: string): Promise<UserRecord | undefined> => {
  await ensureLoaded()
  return storeData!.users.find((user) => user.UserID === id)
}

export const getUserByUsername = async (username: string): Promise<UserRecord | undefined> => {
  await ensureLoaded()
  const normalized = username.trim().toLowerCase()
  return storeData!.users.find((user) => user.Username.trim().toLowerCase() === normalized)
}

export const hasUsers = async (): Promise<boolean> => {
  await ensureLoaded()
  return storeData!.users.length > 0
}

export const getAllUsers = async (): Promise<UserRecord[]> => {
  await ensureLoaded()
  return [...storeData!.users]
}

/**
 * Resolves the effective role of a user.
 *
 * Backwards compatibility: users stored before roles existed have no `Role`.
 * If no user in the store has an explicit admin role, the very first user in
 * `users[]` is treated as admin so the existing single user isn't locked out.
 */
export const getEffectiveRole = async (user: UserRecord): Promise<UserRole> => {
  if (user.Role === "admin" || user.Role === "user") {
    return user.Role
  }

  await ensureLoaded()
  const users = storeData!.users
  const hasExplicitAdmin = users.some((u) => u.Role === "admin")
  if (!hasExplicitAdmin && users.length > 0 && users[0].UserID === user.UserID) {
    return "admin"
  }

  return "user"
}

export const updateUser = async (
  userId: string,
  updates: Partial<
    Pick<UserRecord, "Username" | "Email" | "PasswordHash" | "Role" | "Preferences">
  > & {
    Steam?: UserSteamConfig | null
  },
): Promise<UserRecord | null> => {
  await ensureLoaded()

  const user = storeData!.users.find((u) => u.UserID === userId)
  if (!user) {
    return null
  }

  if (updates.Username !== undefined) {
    user.Username = updates.Username.trim()
  }
  if (updates.Email !== undefined) {
    user.Email = updates.Email
  }
  if (updates.PasswordHash !== undefined) {
    user.PasswordHash = updates.PasswordHash
  }
  if (updates.Role !== undefined) {
    user.Role = updates.Role
  }
  if (updates.Preferences !== undefined) {
    user.Preferences = { ...(user.Preferences || {}), ...updates.Preferences }
  }
  if (updates.Steam !== undefined) {
    if (updates.Steam === null || Object.keys(updates.Steam).length === 0) {
      delete user.Steam
    } else {
      user.Steam = { ...updates.Steam }
    }
  }

  await persist()

  return user
}

export const deleteUser = async (userId: string): Promise<boolean> => {
  await ensureLoaded()

  const index = storeData!.users.findIndex((u) => u.UserID === userId)
  if (index === -1) {
    return false
  }

  storeData!.users.splice(index, 1)
  await persist()

  return true
}

export const createUser = async (input: {
  userId?: string
  username: string
  email?: string
  authProvider: "google" | "local"
  passwordHash?: string
  role?: UserRole
}): Promise<UserRecord> => {
  await ensureLoaded()

  const username = input.username.trim()
  if (!username) {
    throw new Error("Username is required")
  }

  const existing = await getUserByUsername(username)
  if (existing) {
    throw new Error("Username already exists")
  }

  const user: UserRecord = {
    UserID: input.userId || randomUUID(),
    Username: username,
    Email: input.email || "",
    AuthProvider: input.authProvider,
    PasswordHash: input.passwordHash,
    // The very first user in an empty store becomes the admin.
    Role: input.role || (storeData!.users.length === 0 ? "admin" : "user"),
    CreatedAt: new Date().toISOString(),
  }

  storeData!.users.push(user)
  await persist()

  return user
}

export async function createGame(input: Partial<GameRecord>): Promise<GameRecord> {
  await ensureLoaded()

  const game: GameRecord = {
    GameID: input.GameID || randomUUID(),
    appid: input.appid,
    source: input.source || "manual",
    installdir: input.installdir,
    developer: input.developer || "Unknown",
    genres: input.genres || [],
    lDescript: input.lDescript || "",
    s3: input.s3 || [],
    sDescript: input.sDescript || input.title || "",
    title: input.title || "Unknown Game",
  }

  storeData!.games.push(game)
  await persist()

  return game
}

export async function addGameToCatalog(
  discovered: {
    appid: number
    name: string
    installdir: string
    sizeOnDisk: number
  },
  metadata?: {
    title?: string
    description?: string
    shortDescription?: string
    genres?: string[]
    developer?: string
    publisher?: string
    screenshots?: string[]
    headerImage?: string
    isFreeToPlay?: boolean
  },
): Promise<GameRecord> {
  await ensureLoaded()

  const existing = storeData!.games.find((g) => g.appid === discovered.appid)
  if (existing) {
    return existing
  }

  const game: GameRecord = {
    GameID: randomUUID(),
    appid: discovered.appid,
    source: "steam",
    installdir: discovered.installdir,
    developer: metadata?.developer || metadata?.publisher || "Unknown",
    genres: metadata?.genres || [],
    lDescript: metadata?.description || "",
    s3: metadata?.screenshots?.length
      ? [metadata.screenshots[0]]
      : metadata?.headerImage
        ? [metadata.headerImage]
        : [],
    sDescript: metadata?.shortDescription || metadata?.title || discovered.name,
    title: metadata?.title || discovered.name,
  }

  storeData!.games.push(game)
  await persist()

  return game
}

export async function getAllGamesWithSource(): Promise<GameRecord[]> {
  await ensureLoaded()
  return [...storeData!.games]
}

export async function deleteGame(gameId: string): Promise<boolean> {
  await ensureLoaded()

  const index = storeData!.games.findIndex((g) => g.GameID === gameId)
  if (index === -1) {
    return false
  }

  storeData!.games.splice(index, 1)
  await persist()

  return true
}

export async function getGameByAppId(appid: number): Promise<GameRecord | undefined> {
  await ensureLoaded()
  return storeData!.games.find((g) => g.appid === appid)
}

export async function resetStore(): Promise<void> {
  storeData = null
  writeQueue = Promise.resolve()
}
