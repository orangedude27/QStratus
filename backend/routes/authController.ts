import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "crypto"
import { promisify } from "util"
import { OAuth2Client } from "google-auth-library"
import jwt from "jsonwebtoken"
import type { Request, Response } from "express"

import {
  createUser,
  deleteUser,
  getAllUsers,
  getEffectiveRole,
  getUserById,
  getUserByUsername,
  hasUsers,
  updateUser,
  type UserPreferences,
  type UserRole,
  type UserRecord,
} from "../lib/localStore.js"

import type { Token } from "../lib/authToken.js"
import {
  getTokenFromAuthorizationHeader,
  verifyAuthToken,
} from "../lib/authToken.js"
import { encryptSecret } from "../lib/crypto.js"
import type { UserSteamConfig } from "../lib/localStore.js"

const scrypt = promisify(scryptCallback)

const googleClient = process.env.GOOGLE_CLIENT_ID
  ? new OAuth2Client(process.env.GOOGLE_CLIENT_ID)
  : null

const getEnv = (key: string): string => {
  const value = process.env[key]
  if (!value) {
    throw new Error(`${key} is not defined in environment variables`)
  }
  return value
}

export const DEFAULT_PREFERENCES: Required<UserPreferences> = {
  fps: 60,
  bitrateMbps: 12,
  pointerLockDefault: false,
  muteAudio: false,
  showHud: true,
}

const toPublicUser = async (user: UserRecord) => {
  const role = await getEffectiveRole(user)
  return {
    UserID: user.UserID,
    Username: user.Username,
    Email: user.Email,
    AuthProvider: user.AuthProvider,
    Role: role,
    Preferences: {
      ...DEFAULT_PREFERENCES,
      ...(user.Preferences || {}),
    },
    // Never expose encrypted secrets — only presence flags.
    Steam: {
      username: user.Steam?.username || "",
      hasPassword: Boolean(user.Steam?.passwordEncrypted),
      steamId: user.Steam?.steamId || "",
      hasApiKey: Boolean(user.Steam?.apiKeyEncrypted),
    },
  }
}

type AuthedRequest = Request & {
  user?: Token
  storeUser?: UserRecord
}

const getAuthedUser = (req: AuthedRequest): UserRecord | undefined =>
  req.storeUser

const validateUsername = (
  username: unknown,
): { valid: boolean; error?: string; value?: string } => {
  if (typeof username !== "string") {
    return { valid: false, error: "Username must be a string" }
  }
  const trimmed = username.trim()
  if (trimmed.length < 2 || trimmed.length > 32) {
    return {
      valid: false,
      error: "Username must be between 2 and 32 characters",
    }
  }
  return { valid: true, value: trimmed }
}

const validatePreferencesInput = (
  input: unknown,
): { valid: boolean; error?: string; value?: UserPreferences } => {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { valid: false, error: "Preferences must be an object" }
  }

  const prefs = input as Record<string, unknown>
  const value: UserPreferences = {}

  if (prefs.fps !== undefined) {
    if (typeof prefs.fps !== "number" || prefs.fps < 15 || prefs.fps > 120) {
      return { valid: false, error: "fps must be a number between 15 and 120" }
    }
    value.fps = prefs.fps
  }

  if (prefs.bitrateMbps !== undefined) {
    if (
      typeof prefs.bitrateMbps !== "number" ||
      prefs.bitrateMbps < 1 ||
      prefs.bitrateMbps > 50
    ) {
      return {
        valid: false,
        error: "bitrateMbps must be a number between 1 and 50",
      }
    }
    value.bitrateMbps = prefs.bitrateMbps
  }

  for (const boolField of [
    "pointerLockDefault",
    "muteAudio",
    "showHud",
  ] as const) {
    if (prefs[boolField] !== undefined) {
      if (typeof prefs[boolField] !== "boolean") {
        return { valid: false, error: `${boolField} must be a boolean` }
      }
      value[boolField] = prefs[boolField] as boolean
    }
  }

  return { valid: true, value }
}

const createAuthToken = (tokenPayload: Token): string => {
  return jwt.sign(tokenPayload, getEnv("AUTH_SECRET"), {
    expiresIn: "7d",
  })
}

const hashPassword = async (password: string) => {
  const salt = randomBytes(16).toString("hex")
  const key = (await scrypt(password, salt, 64)) as Buffer
  return `${salt}:${key.toString("hex")}`
}

const verifyPassword = async (password: string, storedHash: string) => {
  const [salt, keyHex] = storedHash.split(":")
  if (!salt || !keyHex) {
    return false
  }

  const derivedKey = (await scrypt(password, salt, 64)) as Buffer
  const expectedKey = Buffer.from(keyHex, "hex")

  if (derivedKey.length !== expectedKey.length) {
    return false
  }

  return timingSafeEqual(derivedKey, expectedKey)
}

export const ControllerGoogleAuth = async (
  req: Request,
  res: Response,
): Promise<any> => {
  try {
    if (!googleClient) {
      return res.status(503).json({ error: "Google auth is not configured" })
    }

    const { credential } = req.body

    if (!credential) {
      return res.status(400).json({ error: "Missing credential" })
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    })

    const payload = ticket.getPayload()

    if (!payload) {
      return res.status(401).json({ error: "Invalid token" })
    }

    const googleUser = {
      googleSub: payload.sub,
      email: payload.email,
    }

    const whitelisted_domain = process.env.WHITELISTED_DOMAIN
    if (whitelisted_domain && !googleUser.email?.endsWith(`@${whitelisted_domain}`)) {
      return res.status(401).json({
        error: `Please use your @${whitelisted_domain} email to sign in.`,
      })
    }

    const existingUser = await getUserById(googleUser.googleSub)
    const authToken = createAuthToken({
      userId: googleUser.googleSub,
      email: googleUser.email,
    })

    if (!existingUser) {
      return res.status(403).json({
        error: "User not found",
        token: authToken,
      })
    }

    return res.status(200).json({
      token: authToken,
      user: await toPublicUser(existingUser),
    })
  } catch (error) {
    console.error(error)
    return res.status(401).json({ error: "Google auth failed" })
  }
}

export const ControllerRegisterLocal = async (
  req: Request,
  res: Response,
): Promise<any> => {
  try {
    const { username, password } = req.body as {
      username?: string
      password?: string
    }

    if (!username || !password) {
      return res
        .status(400)
        .json({ error: "Username and password are required" })
    }

    if (password.length < 8) {
      return res
        .status(400)
        .json({ error: "Password must be at least 8 characters" })
    }

    const passwordHash = await hashPassword(password)
    const createdUser = await createUser({
      username,
      email: "",
      authProvider: "local",
      passwordHash,
    })

    const token = createAuthToken({ userId: createdUser.UserID })

    return res.status(201).json({
      token,
      user: await toPublicUser(createdUser),
    })
  } catch (error: any) {
    return res.status(400).json({ error: error.message })
  }
}

export const ControllerLoginLocal = async (
  req: Request,
  res: Response,
): Promise<any> => {
  try {
    const { username, password } = req.body as {
      username?: string
      password?: string
    }

    if (!username || !password) {
      return res
        .status(400)
        .json({ error: "Username and password are required" })
    }

    const user = await getUserByUsername(username)
    if (!user || user.AuthProvider !== "local" || !user.PasswordHash) {
      return res.status(401).json({ error: "Invalid username or password" })
    }

    const isValid = await verifyPassword(password, user.PasswordHash)
    if (!isValid) {
      return res.status(401).json({ error: "Invalid username or password" })
    }

    const token = createAuthToken({
      userId: user.UserID,
      email: user.Email || undefined,
    })

    return res.status(200).json({
      token,
      user: await toPublicUser(user),
    })
  } catch (error: any) {
    return res.status(400).json({ error: error.message })
  }
}

export const ControllerCreateUser = async (
  req: Request,
  res: Response,
): Promise<any> => {
  try {
    const { username } = req.body as { username?: string }

    if (!username) {
      throw new Error("Username is required")
    }

    const token = getTokenFromAuthorizationHeader(req)
    const decodedToken = verifyAuthToken(token)

    const createdUser = await createUser({
      userId: decodedToken.userId,
      username,
      email: decodedToken.email ?? "",
      authProvider: "google",
    })

    return res.status(201).json({ user: await toPublicUser(createdUser) })
  } catch (error: any) {
    return res.status(400).json({ error: error.message })
  }
}

export const ControllerGetUserByToken = async (
  req: Request,
  res: Response,
): Promise<any> => {
  try {
    const token = getTokenFromAuthorizationHeader(req)
    const decodedToken = verifyAuthToken(token)
    const user = await getUserById(decodedToken.userId)

    if (!user) {
      return res.status(404).json({ error: "User not found" })
    }

    return res.status(200).json({ user: await toPublicUser(user) })
  } catch (error: any) {
    return res.status(401).json({ error: error.message })
  }
}

export const ControllerLogout = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  res.status(200).json({ ok: true })
}

export const ControllerGetAuthConfig = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  const googleEnabled = Boolean(process.env.GOOGLE_CLIENT_ID)
  const whitelistEnabled = process.env.WHITELISTED_USERS
    ? JSON.parse(process.env.WHITELISTED_USERS).length > 0
    : false

  res.status(200).json({
    googleEnabled,
    whitelistEnabled,
    localEnabled: true,
  })
}

export const ControllerBootstrap = async (
  req: Request,
  res: Response,
): Promise<any> => {
  try {
    const { username, password, email } = req.body as {
      username?: string
      password?: string
      email?: string
    }

    if (!username || !password) {
      return res
        .status(400)
        .json({ error: "Username and password are required" })
    }

    if (password.length < 8) {
      return res
        .status(400)
        .json({ error: "Password must be at least 8 characters" })
    }

    const usersExist = await hasUsers()
    if (usersExist) {
      return res
        .status(409)
        .json({ error: "Bootstrap already completed — users exist" })
    }

    const passwordHash = await hashPassword(password)
    const createdUser = await createUser({
      username,
      email: email || "",
      authProvider: "local",
      passwordHash,
    })

    const token = createAuthToken({ userId: createdUser.UserID })

    return res.status(201).json({
      message: "Admin account created",
      token,
      user: await toPublicUser(createdUser),
    })
  } catch (error: any) {
    return res.status(400).json({ error: error.message })
  }
}

export const ControllerGetMe = async (
  req: Request,
  res: Response,
): Promise<any> => {
  try {
    const token = getTokenFromAuthorizationHeader(req)
    const decodedToken = verifyAuthToken(token)
    const user = await getUserById(decodedToken.userId)

    if (!user) {
      return res.status(404).json({ error: "User not found" })
    }

    return res.status(200).json({ user: await toPublicUser(user) })
  } catch (error: any) {
    return res.status(401).json({ error: error.message })
  }
}

export const ControllerPatchMe = async (
  req: Request,
  res: Response,
): Promise<any> => {
  try {
    const token = getTokenFromAuthorizationHeader(req)
    const decodedToken = verifyAuthToken(token)
    const user = await getUserById(decodedToken.userId)

    if (!user) {
      return res.status(404).json({ error: "User not found" })
    }

    const { username, email, preferences, currentPassword, newPassword } =
      req.body as {
        username?: string
        email?: string
        preferences?: Partial<UserPreferences>
        currentPassword?: string
        newPassword?: string
      }

    const updates: Partial<
      Pick<UserRecord, "Username" | "Email" | "PasswordHash" | "Preferences">
    > = {}

    if (username !== undefined) {
      const check = validateUsername(username)
      if (!check.valid) {
        return res.status(400).json({ error: check.error })
      }
      const existing = await getUserByUsername(check.value!)
      if (existing && existing.UserID !== user.UserID) {
        return res.status(409).json({ error: "Username already taken" })
      }
      updates.Username = check.value
    }

    if (email !== undefined) {
      if (typeof email !== "string") {
        return res.status(400).json({ error: "Email must be a string" })
      }
      updates.Email = email.trim()
    }

    if (newPassword !== undefined) {
      if (typeof newPassword !== "string" || newPassword.length < 8) {
        return res
          .status(400)
          .json({ error: "New password must be at least 8 characters" })
      }

      if (user.AuthProvider === "local" && user.PasswordHash) {
        if (!currentPassword) {
          return res
            .status(400)
            .json({ error: "Current password is required" })
        }
        const isValid = await verifyPassword(currentPassword, user.PasswordHash)
        if (!isValid) {
          return res
            .status(401)
            .json({ error: "Current password is incorrect" })
        }
      }

      updates.PasswordHash = await hashPassword(newPassword)
    }

    if (preferences !== undefined) {
      const check = validatePreferencesInput(preferences)
      if (!check.valid) {
        return res.status(400).json({ error: check.error })
      }
      updates.Preferences = { ...(user.Preferences || {}), ...check.value }
    }

    const updated = await updateUser(user.UserID, updates)
    if (!updated) {
      return res.status(404).json({ error: "User not found" })
    }

    return res.status(200).json({ user: await toPublicUser(updated) })
  } catch (error: any) {
    return res.status(401).json({ error: error.message })
  }
}

export const ControllerListUsers = async (
  req: Request,
  res: Response,
): Promise<any> => {
  try {
    const users = await getAllUsers()
    return res
      .status(200)
      .json({ users: await Promise.all(users.map(toPublicUser)) })
  } catch (error: any) {
    return res.status(500).json({ error: error.message })
  }
}

export const ControllerAdminUpdateUser = async (
  req: Request,
  res: Response,
): Promise<any> => {
  try {
    const authedReq = req as AuthedRequest
    const caller = getAuthedUser(authedReq)
    if (!caller) {
      return res.status(401).json({ error: "Authentication required" })
    }

    const { id } = req.params as { id: string }
    const target = await getUserById(id)
    if (!target) {
      return res.status(404).json({ error: "User not found" })
    }

    const { role, newPassword } = req.body as {
      role?: UserRole
      newPassword?: string
    }

    const updates: Partial<Pick<UserRecord, "Role" | "PasswordHash">> = {}

    if (role !== undefined) {
      if (role !== "admin" && role !== "user") {
        return res
          .status(400)
          .json({ error: "Role must be 'admin' or 'user'" })
      }

      if (role === "user" && target.UserID === caller.UserID) {
        const users = await getAllUsers()
        const roles = await Promise.all(users.map(getEffectiveRole))
        const adminCount = roles.filter((r) => r === "admin").length
        if (adminCount <= 1) {
          return res
            .status(400)
            .json({ error: "Cannot demote the only admin" })
        }
      }

      updates.Role = role
    }

    if (newPassword !== undefined) {
      if (typeof newPassword !== "string" || newPassword.length < 8) {
        return res
          .status(400)
          .json({ error: "New password must be at least 8 characters" })
      }
      updates.PasswordHash = await hashPassword(newPassword)
    }

    const updated = await updateUser(target.UserID, updates)
    if (!updated) {
      return res.status(404).json({ error: "User not found" })
    }

    return res.status(200).json({ user: await toPublicUser(updated) })
  } catch (error: any) {
    return res.status(500).json({ error: error.message })
  }
}

export const ControllerAdminDeleteUser = async (
  req: Request,
  res: Response,
): Promise<any> => {
  try {
    const authedReq = req as AuthedRequest
    const caller = getAuthedUser(authedReq)
    if (!caller) {
      return res.status(401).json({ error: "Authentication required" })
    }

    const { id } = req.params as { id: string }

    if (id === caller.UserID) {
      return res
        .status(400)
        .json({ error: "Cannot delete your own account" })
    }

    const deleted = await deleteUser(id)
    if (!deleted) {
      return res.status(404).json({ error: "User not found" })
    }

    return res.status(200).json({ deleted: true, userId: id })
  } catch (error: any) {
    return res.status(500).json({ error: error.message })
  }
}

export const ControllerAdminCreateUser = async (
  req: Request,
  res: Response,
): Promise<any> => {
  try {
    const { username, password, email, role } = req.body as {
      username?: string
      password?: string
      email?: string
      role?: UserRole
    }

    if (!username) {
      return res
        .status(400)
        .json({ error: "Username and password are required" })
    }

    const check = validateUsername(username)
    if (!check.valid) {
      return res.status(400).json({ error: check.error })
    }

    if (role !== undefined && role !== "admin" && role !== "user") {
      return res
        .status(400)
        .json({ error: "Role must be 'admin' or 'user'" })
    }

    let passwordHash: string | undefined
    if (password !== undefined) {
      if (typeof password !== "string" || password.length < 8) {
        return res
          .status(400)
          .json({ error: "Password must be at least 8 characters" })
      }
      passwordHash = await hashPassword(password)
    }

    const createdUser = await createUser({
      username: check.value!,
      email: email || "",
      authProvider: passwordHash ? "local" : "google",
      passwordHash,
      role,
    })

    return res.status(201).json({ user: await toPublicUser(createdUser) })
  } catch (error: any) {
    return res.status(400).json({ error: error.message })
  }
}

export const ControllerPatchMeSteam = async (
  req: Request,
  res: Response,
): Promise<any> => {
  try {
    const token = getTokenFromAuthorizationHeader(req)
    const decodedToken = verifyAuthToken(token)
    const user = await getUserById(decodedToken.userId)

    if (!user) {
      return res.status(404).json({ error: "User not found" })
    }

    const { username, password, steamId, apiKey } = req.body as {
      username?: string
      password?: string | null
      steamId?: string
      apiKey?: string | null
    }

    const steam: UserSteamConfig = { ...(user.Steam || {}) }

    if (username !== undefined) {
      if (typeof username !== "string") {
        return res.status(400).json({ error: "Steam username must be a string" })
      }
      steam.username = username.trim()
    }

    if (password !== undefined) {
      if (password === null) {
        delete steam.passwordEncrypted
      } else if (typeof password !== "string") {
        return res
          .status(400)
          .json({ error: "Steam password must be a string or null" })
      } else if (password.length > 0) {
        // Empty string means "leave blank to keep existing" — no change.
        steam.passwordEncrypted = encryptSecret(password)
      }
    }

    if (steamId !== undefined) {
      if (typeof steamId !== "string") {
        return res.status(400).json({ error: "SteamID must be a string" })
      }
      const trimmedSteamId = steamId.trim()
      if (trimmedSteamId.length > 0 && !/^\d{1,32}$/.test(trimmedSteamId)) {
        return res
          .status(400)
          .json({ error: "SteamID must be a numeric SteamID (digits only)" })
      }
      steam.steamId = trimmedSteamId
    }

    if (apiKey !== undefined) {
      if (apiKey === null) {
        delete steam.apiKeyEncrypted
      } else if (typeof apiKey !== "string") {
        return res
          .status(400)
          .json({ error: "Steam API key must be a string or null" })
      } else if (apiKey.length > 0) {
        steam.apiKeyEncrypted = encryptSecret(apiKey)
      }
    }

    const updated = await updateUser(user.UserID, { Steam: steam })
    if (!updated) {
      return res.status(404).json({ error: "User not found" })
    }

    return res.status(200).json({ user: await toPublicUser(updated) })
  } catch (error: any) {
    return res.status(401).json({ error: error.message })
  }
}

export const ControllerDeleteMeSteam = async (
  req: Request,
  res: Response,
): Promise<any> => {
  try {
    const token = getTokenFromAuthorizationHeader(req)
    const decodedToken = verifyAuthToken(token)
    const user = await getUserById(decodedToken.userId)

    if (!user) {
      return res.status(404).json({ error: "User not found" })
    }

    const updated = await updateUser(user.UserID, { Steam: null })
    if (!updated) {
      return res.status(404).json({ error: "User not found" })
    }

    return res.status(200).json({ user: await toPublicUser(updated) })
  } catch (error: any) {
    return res.status(401).json({ error: error.message })
  }
}
