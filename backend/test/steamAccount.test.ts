import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import request from "supertest"
import express from "express"
import { readFile } from "fs/promises"

import { setupTestEnv, cleanupTestEnv } from "./setup.js"
import { encryptSecret, decryptSecret } from "../lib/crypto.js"

let app: express.Application
let testEnv: ReturnType<typeof setupTestEnv>
let authRoutes: any
let gamesRoutes: any

beforeEach(async () => {
  vi.resetModules()
  testEnv = await setupTestEnv()
  const authModule = await import("../routes/auth.js")
  const gamesModule = await import("../routes/games.js")
  authRoutes = authModule.default
  gamesRoutes = gamesModule.default
  app = express()
  app.use(express.json())
  app.use("/auth", authRoutes)
  app.use("/games", gamesRoutes)
})

afterEach(async () => {
  await cleanupTestEnv(testEnv.dataFile)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const registerUser = async (username: string, password = "password123") => {
  const response = await request(app)
    .post("/auth/local/register")
    .send({ username, password })
  expect(response.status).toBe(201)
  return {
    token: response.body.token as string,
    user: response.body.user as any,
  }
}

describe("encryptSecret / decryptSecret", () => {
  it("should roundtrip a plaintext secret", () => {
    const encrypted = encryptSecret("hunter2-super-secret")
    expect(encrypted).not.toContain("hunter2-super-secret")
    expect(encrypted.split(":")).toHaveLength(3)
    expect(decryptSecret(encrypted)).toBe("hunter2-super-secret")
  })

  it("should produce different ciphertexts for the same input (random IV)", () => {
    expect(encryptSecret("same")).not.toBe(encryptSecret("same"))
  })

  it("should throw when the ciphertext is tampered with", () => {
    const encrypted = encryptSecret("tamper-me")
    const [iv, tag, data] = encrypted.split(":")
    const flipped = Buffer.from(data, "hex")
    flipped[0] ^= 0xff
    expect(() => decryptSecret(`${iv}:${tag}:${flipped.toString("hex")}`)).toThrow()
  })

  it("should throw on invalid formats", () => {
    expect(() => decryptSecret("not-a-valid-secret")).toThrow()
    expect(() => decryptSecret("a:b")).toThrow()
  })

  it("should not decrypt with a different AUTH_SECRET", async () => {
    const encrypted = encryptSecret("key-bound")
    process.env.AUTH_SECRET = "a-completely-different-secret"
    vi.resetModules()
    // Fresh import so the module-level key cache is rebuilt with the new secret.
    const freshCrypto = await import("../lib/crypto.js")
    expect(() => freshCrypto.decryptSecret(encrypted)).toThrow()
  })
})

describe("PATCH /auth/me/steam", () => {
  it("should store credentials encrypted and never leak them", async () => {
    const { token, user } = await registerUser("steamuser")

    const response = await request(app)
      .patch("/auth/me/steam")
      .set("Authorization", `Bearer ${token}`)
      .send({
        username: "  mysteamname  ",
        password: "steam-password-1",
        steamId: "76561198000000000",
        apiKey: "APIKEY123",
      })

    expect(response.status).toBe(200)
    expect(response.body.user.Steam).toEqual({
      username: "mysteamname",
      hasPassword: true,
      steamId: "76561198000000000",
      hasApiKey: true,
    })

    const bodyString = JSON.stringify(response.body)
    expect(bodyString).not.toContain("steam-password-1")
    expect(bodyString).not.toContain("APIKEY123")
    expect(response.body.user.Steam).not.toHaveProperty("passwordEncrypted")
    expect(response.body.user.Steam).not.toHaveProperty("apiKeyEncrypted")

    // The store must contain ciphertext, not plaintext.
    const raw = await readFile(testEnv.dataFile, "utf8")
    expect(raw).not.toContain("steam-password-1")
    expect(raw).not.toContain("APIKEY123")
    expect(raw).toContain("passwordEncrypted")
    expect(raw).toContain("apiKeyEncrypted")
    expect(user).toHaveProperty("UserID")
  })

  it("should preserve existing password when submitting an empty string", async () => {
    const { token } = await registerUser("steamuser2")

    await request(app)
      .patch("/auth/me/steam")
      .set("Authorization", `Bearer ${token}`)
      .send({ username: "keepme", password: "initial-pass", apiKey: "key-1" })

    const response = await request(app)
      .patch("/auth/me/steam")
      .set("Authorization", `Bearer ${token}`)
      .send({ password: "", apiKey: "" })

    expect(response.status).toBe(200)
    expect(response.body.user.Steam.hasPassword).toBe(true)
    expect(response.body.user.Steam.hasApiKey).toBe(true)
    expect(response.body.user.Steam.username).toBe("keepme")
  })

  it("should clear password and apiKey when null is sent", async () => {
    const { token } = await registerUser("steamuser3")

    await request(app)
      .patch("/auth/me/steam")
      .set("Authorization", `Bearer ${token}`)
      .send({ username: "clearme", password: "some-pass", apiKey: "some-key" })

    const response = await request(app)
      .patch("/auth/me/steam")
      .set("Authorization", `Bearer ${token}`)
      .send({ password: null, apiKey: null })

    expect(response.status).toBe(200)
    expect(response.body.user.Steam.hasPassword).toBe(false)
    expect(response.body.user.Steam.hasApiKey).toBe(false)
    expect(response.body.user.Steam.username).toBe("clearme")
  })

  it("should reject a non-numeric steamId with 400", async () => {
    const { token } = await registerUser("steamuser4")

    const response = await request(app)
      .patch("/auth/me/steam")
      .set("Authorization", `Bearer ${token}`)
      .send({ steamId: "not-a-number" })

    expect(response.status).toBe(400)
  })

  it("should return 401 without a token", async () => {
    const response = await request(app)
      .patch("/auth/me/steam")
      .send({ username: "hacker" })
    expect(response.status).toBe(401)
  })
})

describe("DELETE /auth/me/steam", () => {
  it("should clear the entire Steam config", async () => {
    const { token } = await registerUser("steamuser5")

    await request(app)
      .patch("/auth/me/steam")
      .set("Authorization", `Bearer ${token}`)
      .send({
        username: "gone",
        password: "secret-pass",
        steamId: "76561198000000001",
        apiKey: "secret-key",
      })

    const response = await request(app)
      .delete("/auth/me/steam")
      .set("Authorization", `Bearer ${token}`)

    expect(response.status).toBe(200)
    expect(response.body.user.Steam).toEqual({
      username: "",
      hasPassword: false,
      steamId: "",
      hasApiKey: false,
    })
  })

  it("should return 401 without a token", async () => {
    const response = await request(app).delete("/auth/me/steam")
    expect(response.status).toBe(401)
  })
})

describe("GET /games/steam/owned", () => {
  const configureSteam = async (token: string) => {
    const response = await request(app)
      .patch("/auth/me/steam")
      .set("Authorization", `Bearer ${token}`)
      .send({
        steamId: "76561198000000002",
        apiKey: "steam-api-key",
        password: "steam-pass",
      })
    expect(response.status).toBe(200)
  }

  it("should return 401 without auth", async () => {
    const response = await request(app).get("/games/steam/owned")
    expect(response.status).toBe(401)
  })

  it("should return 400 when SteamID/API key are not configured", async () => {
    const { token } = await registerUser("nosteam")

    const response = await request(app)
      .get("/games/steam/owned")
      .set("Authorization", `Bearer ${token}`)

    expect(response.status).toBe(400)
    expect(response.body.error).toBe(
      "SteamID and Steam Web API key must be configured in Settings first.",
    )
  })

  it("should return owned games sorted by playtime with header URLs", async () => {
    const { token } = await registerUser("withsteam")
    await configureSteam(token)

    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        response: {
          games: [
            { appid: 440, name: "Team Fortress 2", playtime_minutes: 100 },
            { appid: 730, name: "Counter-Strike 2", playtime_minutes: 5000 },
            { appid: 570, name: "Dota 2" },
          ],
        },
      }),
    }))
    vi.stubGlobal("fetch", fetchMock)
    // Re-resolve the module instance after vi.resetModules() so the spy
    // attaches to the one gamesController actually uses.
    const steamScannerModule = await import("../lib/steamScanner.js")
    vi.spyOn(steamScannerModule, "scanSteamLibrary").mockResolvedValue([
      {
        appid: 730,
        name: "Counter-Strike 2",
        installdir: "Counter-Strike Global Offensive",
        sizeOnDisk: 40000,
        lastUpdated: 0,
        stateFlags: 4,
      },
    ])

    const response = await request(app)
      .get("/games/steam/owned")
      .set("Authorization", `Bearer ${token}`)

    expect(response.status).toBe(200)
    expect(response.body.games).toEqual([
      {
        appid: 730,
        name: "Counter-Strike 2",
        playtimeMinutes: 5000,
        headerUrl:
          "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/730/header.jpg",
      },
      {
        appid: 440,
        name: "Team Fortress 2",
        playtimeMinutes: 100,
        headerUrl:
          "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/440/header.jpg",
      },
      {
        appid: 570,
        name: "Dota 2",
        playtimeMinutes: 0,
        headerUrl:
          "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/570/header.jpg",
      },
    ])
    expect(response.body.installedAppIds).toEqual([730])

    const calledUrl = fetchMock.mock.calls[0][0] as string
    expect(calledUrl).toContain("IPlayerService/GetOwnedGames/v1")
    expect(calledUrl).toContain("steamid=76561198000000002")
    expect(calledUrl).toContain("include_appinfo=1")
    expect(calledUrl).toContain("include_played_free_games=1")
    // The decrypted API key is sent to Steam, never echoed to the client.
    const bodyString = JSON.stringify(response.body)
    expect(bodyString).not.toContain("steam-api-key")
  })

  it("should return 502 when the Steam Web API fails", async () => {
    const { token } = await registerUser("steamfail")
    await configureSteam(token)

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 503 })),
    )

    const response = await request(app)
      .get("/games/steam/owned")
      .set("Authorization", `Bearer ${token}`)

    expect(response.status).toBe(502)
  })
})