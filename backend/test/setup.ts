import { unlink, access } from "fs/promises"
import path from "path"
import { randomUUID } from "crypto"
import jwt from "jsonwebtoken"
import { clearStore } from "../lib/rateLimiter.js"
import { resetStore } from "../lib/localStore.js"

export const TEST_AUTH_SECRET = "test-secret-key-for-vitest-only"

/**
 * Create a valid test JWT signed with the same AUTH_SECRET used by
 * setupTestEnv(), for use against requireAuth-protected routes.
 */
export const makeTestAuthToken = (): string =>
  jwt.sign(
    { userId: "test-user-id", email: "test@example.com" },
    TEST_AUTH_SECRET,
  )

export const testAuthHeader = (): Record<string, string> => ({
  Authorization: `Bearer ${makeTestAuthToken()}`,
})

const ensureDeleted = async (file: string) => {
  try {
    await access(file)
    await unlink(file)
  } catch {
    // File doesn't exist, nothing to do
  }
}

export const setupTestEnv = async () => {
  const testDir = path.resolve(process.cwd(), "test")
  // Unique per test file/run so parallel vitest workers never share a store file.
  const dataFile = path.join(
    testDir,
    `test_store_${process.pid}_${randomUUID()}.json`,
  )
  const seedFile = path.join(process.cwd(), "data", "games.json")

  process.env.AUTH_SECRET = TEST_AUTH_SECRET
  process.env.DATA_FILE = dataFile
  process.env.SEED_GAMES_FILE = seedFile
  process.env.GOOGLE_CLIENT_ID = ""
  process.env.WHITELISTED_USERS = "[]"
  process.env.STRATUSD_PASSWORD = "test-password"

  clearStore()
  resetStore()
  await ensureDeleted(dataFile)

  return { dataFile, seedFile }
}

export const cleanupTestEnv = async (dataFile: string) => {
  try {
    await unlink(dataFile)
  } catch {
    // File may not exist
  }
}
