import type { NextFunction, Request, Response } from "express"

import {
  getTokenFromAuthorizationHeader,
  verifyAuthToken,
  type Token,
} from "./authToken.js"
import { getEffectiveRole, getUserById, type UserRecord } from "./localStore.js"

/**
 * Middleware that requires a valid Bearer JWT in the Authorization header.
 * Responds with 401 when the token is missing or invalid.
 */
export function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  try {
    const token = getTokenFromAuthorizationHeader(req)
    const payload = verifyAuthToken(token)
    ;(req as Request & { user?: unknown }).user = payload
    next()
  } catch (error) {
    res.status(401).json({ error: (error as Error).message })
  }
}

/**
 * Middleware that requires the authenticated user to have the effective
 * admin role. Must run after requireAuth (it will authenticate on its own
 * if req.user was not set). Responds with 401 for invalid auth and 403 for
 * non-admin users. Attaches `req.storeUser` with the full UserRecord.
 */
export async function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const requestWithUser = req as Request & {
      user?: unknown
      storeUser?: UserRecord
    }

    let token = requestWithUser.user as Token | undefined
    if (!token || typeof token !== "object" || !("userId" in token)) {
      const rawToken = getTokenFromAuthorizationHeader(req)
      token = verifyAuthToken(rawToken)
    }

    const user = await getUserById(token.userId)
    if (!user) {
      res.status(403).json({ error: "User not found" })
      return
    }

    const role = await getEffectiveRole(user)
    if (role !== "admin") {
      res.status(403).json({ error: "Admin access required" })
      return
    }

    requestWithUser.user = token
    requestWithUser.storeUser = user
    next()
  } catch (error) {
    res.status(401).json({ error: (error as Error).message })
  }
}

export default requireAuth