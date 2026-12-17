import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import request from "supertest"
import express from "express"
import jwt from "jsonwebtoken"
import { writeFile } from "fs/promises"

import { setupTestEnv, cleanupTestEnv, TEST_AUTH_SECRET } from "./setup.js"

let app: express.Application
let testEnv: ReturnType<typeof setupTestEnv>
let authRoutes: any

beforeEach(async () => {
  vi.resetModules()
  testEnv = await setupTestEnv()
  const authModule = await import("../routes/auth.js")
  authRoutes = authModule.default
  app = express()
  app.use(express.json())
  app.use("/auth", authRoutes)
})

afterEach(async () => {
  await cleanupTestEnv(testEnv.dataFile)
  vi.restoreAllMocks()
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

const bootstrapAdmin = async (username = "rootadmin") => {
  const response = await request(app)
    .post("/auth/bootstrap")
    .send({ username, password: "password123" })
  expect(response.status).toBe(201)
  return {
    token: response.body.token as string,
    user: response.body.user as any,
  }
}

describe("GET /auth/me", () => {
  it("should return user with Role and default Preferences", async () => {
    const { token, user } = await registerUser("meuser")

    const response = await request(app)
      .get("/auth/me")
      .set("Authorization", `Bearer ${token}`)

    expect(response.status).toBe(200)
    expect(response.body.user).toHaveProperty("UserID", user.UserID)
    expect(response.body.user).toHaveProperty("Username", "meuser")
    expect(response.body.user).toHaveProperty("Role")
    expect(response.body.user.Preferences).toEqual({
      fps: 60,
      bitrateMbps: 12,
      pointerLockDefault: false,
      muteAudio: false,
      showHud: true,
    })
    expect(response.body.user).not.toHaveProperty("PasswordHash")
  })

  it("should return 401 without a token", async () => {
    const response = await request(app).get("/auth/me")
    expect(response.status).toBe(401)
  })

  it("should treat a legacy user without Role as admin when no admin exists", async () => {
    const legacyUser = {
      UserID: "legacy-user",
      Username: "legacy",
      Email: "legacy@example.com",
      AuthProvider: "local",
      PasswordHash: "unused:salt:hash",
    }
    await writeFile(
      testEnv.dataFile,
      JSON.stringify({ users: [legacyUser], games: [] }),
      "utf8",
    )

    const token = jwt.sign({ userId: "legacy-user" }, TEST_AUTH_SECRET)
    const response = await request(app)
      .get("/auth/me")
      .set("Authorization", `Bearer ${token}`)

    expect(response.status).toBe(200)
    expect(response.body.user.Role).toBe("admin")

    // Legacy admin can use admin endpoints
    const usersResponse = await request(app)
      .get("/auth/users")
      .set("Authorization", `Bearer ${token}`)
    expect(usersResponse.status).toBe(200)
  })
})

describe("PATCH /auth/me", () => {
  it("should update username and email", async () => {
    const { token } = await registerUser("patchuser")

    const response = await request(app)
      .patch("/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ username: "patcheduser", email: "patched@example.com" })

    expect(response.status).toBe(200)
    expect(response.body.user.Username).toBe("patcheduser")
    expect(response.body.user.Email).toBe("patched@example.com")
  })

  it("should reject invalid usernames (too short)", async () => {
    const { token } = await registerUser("patchuser2")

    const response = await request(app)
      .patch("/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ username: "a" })

    expect(response.status).toBe(400)
  })

  it("should reject duplicate usernames with 409", async () => {
    const first = await registerUser("firstuser")
    await registerUser("seconduser")

    const response = await request(app)
      .patch("/auth/me")
      .set("Authorization", `Bearer ${first.token}`)
      .send({ username: "seconduser" })

    expect(response.status).toBe(409)
  })

  it("should update preferences and merge with defaults", async () => {
    const { token } = await registerUser("prefsuser")

    const response = await request(app)
      .patch("/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ preferences: { fps: 30, muteAudio: true } })

    expect(response.status).toBe(200)
    expect(response.body.user.Preferences).toEqual({
      fps: 30,
      bitrateMbps: 12,
      pointerLockDefault: false,
      muteAudio: true,
      showHud: true,
    })
  })

  it("should reject out-of-range preferences", async () => {
    const { token } = await registerUser("prefsuser2")

    const badFps = await request(app)
      .patch("/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ preferences: { fps: 200 } })
    expect(badFps.status).toBe(400)

    const badBitrate = await request(app)
      .patch("/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ preferences: { bitrateMbps: 0 } })
    expect(badBitrate.status).toBe(400)

    const badBool = await request(app)
      .patch("/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ preferences: { showHud: "yes" } })
    expect(badBool.status).toBe(400)
  })

  it("should change password with valid currentPassword", async () => {
    const { token } = await registerUser("pwuser", "oldpassword1")

    const response = await request(app)
      .patch("/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ currentPassword: "oldpassword1", newPassword: "newpassword2" })

    expect(response.status).toBe(200)

    const login = await request(app)
      .post("/auth/local/login")
      .send({ username: "pwuser", password: "newpassword2" })
    expect(login.status).toBe(200)

    const oldLogin = await request(app)
      .post("/auth/local/login")
      .send({ username: "pwuser", password: "oldpassword1" })
    expect(oldLogin.status).toBe(401)
  })

  it("should reject wrong currentPassword with 401", async () => {
    const { token } = await registerUser("pwuser2", "oldpassword3")

    const response = await request(app)
      .patch("/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ currentPassword: "wrongpassword", newPassword: "newpassword4" })

    expect(response.status).toBe(401)
  })

  it("should reject short newPassword", async () => {
    const { token } = await registerUser("pwuser3", "oldpassword5")

    const response = await request(app)
      .patch("/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ currentPassword: "oldpassword5", newPassword: "short" })

    expect(response.status).toBe(400)
  })

  it("should return 401 without a token", async () => {
    const response = await request(app)
      .patch("/auth/me")
      .send({ username: "hacker" })
    expect(response.status).toBe(401)
  })
})

describe("Admin user management", () => {
  let adminToken: string
  let adminId: string

  beforeEach(async () => {
    const admin = await bootstrapAdmin("superadmin")
    adminToken = admin.token
    adminId = admin.user.UserID
  })

  describe("GET /auth/users", () => {
    it("should return 401 unauthenticated", async () => {
      const response = await request(app).get("/auth/users")
      expect(response.status).toBe(401)
    })

    it("should return 403 for non-admin users", async () => {
      const user = await registerUser("plainuser")
      const response = await request(app)
        .get("/auth/users")
        .set("Authorization", `Bearer ${user.token}`)
      expect(response.status).toBe(403)
    })

    it("should list users for admin", async () => {
      await registerUser("listeduser")
      const response = await request(app)
        .get("/auth/users")
        .set("Authorization", `Bearer ${adminToken}`)

      expect(response.status).toBe(200)
      expect(Array.isArray(response.body.users)).toBe(true)
      expect(response.body.users.length).toBeGreaterThanOrEqual(2)
      expect(response.body.users[0]).not.toHaveProperty("PasswordHash")
    })
  })

  describe("PATCH /auth/users/:id", () => {
    it("should return 403 for non-admin users", async () => {
      const user = await registerUser("plainuser2")
      const response = await request(app)
        .patch(`/auth/users/${user.user.UserID}`)
        .set("Authorization", `Bearer ${user.token}`)
        .send({ role: "admin" })
      expect(response.status).toBe(403)
    })

    it("should promote a user when called by admin", async () => {
      const user = await registerUser("promotee")
      const response = await request(app)
        .patch(`/auth/users/${user.user.UserID}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ role: "admin" })

      expect(response.status).toBe(200)
      expect(response.body.user.Role).toBe("admin")
    })

    it("should return 404 for unknown user", async () => {
      const response = await request(app)
        .patch("/auth/users/does-not-exist")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ role: "user" })
      expect(response.status).toBe(404)
    })

    it("should block self-demotion of the only admin", async () => {
      const response = await request(app)
        .patch(`/auth/users/${adminId}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ role: "user" })
      expect(response.status).toBe(400)
    })

    it("should allow self-demotion when another admin exists", async () => {
      const second = await registerUser("secondadmin")
      await request(app)
        .patch(`/auth/users/${second.user.UserID}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ role: "admin" })

      const response = await request(app)
        .patch(`/auth/users/${adminId}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ role: "user" })
      expect(response.status).toBe(200)
      expect(response.body.user.Role).toBe("user")
    })
  })

  describe("DELETE /auth/users/:id", () => {
    it("should return 403 for non-admin users", async () => {
      const target = await registerUser("deleteme")
      const attacker = await registerUser("attacker")

      const response = await request(app)
        .delete(`/auth/users/${target.user.UserID}`)
        .set("Authorization", `Bearer ${attacker.token}`)
      expect(response.status).toBe(403)
    })

    it("should delete a user when called by admin", async () => {
      const target = await registerUser("deleteduser")

      const response = await request(app)
        .delete(`/auth/users/${target.user.UserID}`)
        .set("Authorization", `Bearer ${adminToken}`)

      expect(response.status).toBe(200)
      expect(response.body).toEqual({ deleted: true, userId: target.user.UserID })
    })

    it("should block deleting your own account", async () => {
      const response = await request(app)
        .delete(`/auth/users/${adminId}`)
        .set("Authorization", `Bearer ${adminToken}`)
      expect(response.status).toBe(400)
      expect(response.body.error).toBe("Cannot delete your own account")
    })

    it("should return 404 for unknown user", async () => {
      const response = await request(app)
        .delete("/auth/users/does-not-exist")
        .set("Authorization", `Bearer ${adminToken}`)
      expect(response.status).toBe(404)
    })
  })

  describe("POST /auth/users", () => {
    it("should allow admin to create a user", async () => {
      const response = await request(app)
        .post("/auth/users")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ username: "createdbyadmin", password: "password123" })

      expect(response.status).toBe(201)
      expect(response.body.user.Username).toBe("createdbyadmin")
      expect(response.body.user.Role).toBe("user")
    })

    it("should return 403 for non-admin users", async () => {
      const user = await registerUser("plainuser3")
      const response = await request(app)
        .post("/auth/users")
        .set("Authorization", `Bearer ${user.token}`)
        .send({ username: "sneakuser", password: "password123" })
      expect(response.status).toBe(403)
    })
  })
})