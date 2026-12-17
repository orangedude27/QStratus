import type { Request, Response } from "express"

import { triggerDownload, getDownloadStatus } from "../lib/dockerTrigger.js"
import type { DownloadOptions } from "../lib/dockerTrigger.js"
import { getUserById } from "../lib/localStore.js"
import { decryptSecret } from "../lib/crypto.js"
import type { Token } from "../lib/authToken.js"

type DownloadRequest = {
  appids: number[]
  steamGuardCode?: string
}

export const ControllerTriggerDownload = async (
  req: Request<{}, {}, DownloadRequest>,
  res: Response,
): Promise<void> => {
  const { appids, steamGuardCode } = req.body

  if (!appids || !Array.isArray(appids) || appids.length === 0) {
    res.status(400).json({ error: "Valid appids array is required" })
    return
  }

  try {
    const options: DownloadOptions = {}

    if (typeof steamGuardCode === "string" && steamGuardCode.trim().length > 0) {
      options.steamGuardCode = steamGuardCode.trim()
    }

    // Forward the requesting user's stored Steam credentials (if configured)
    // so SteamCMD can log in on their behalf. Never log the secrets.
    const userId = (req as Request & { user?: Token }).user?.userId
    if (userId) {
      const user = await getUserById(userId)
      if (user?.Steam?.username) {
        options.steamUser = user.Steam.username
        if (user.Steam.passwordEncrypted) {
          try {
            options.steamPassword = decryptSecret(user.Steam.passwordEncrypted)
          } catch {
            // Stored secret is undecryptable (wrong key/tampered) — fall back
            // to server-wide credentials or anonymous download.
          }
        }
      }
    }

    const result = await triggerDownload(appids, options)

    if (!result.success) {
      res.status(500).json({ error: result.message })
      return
    }

    res.status(202).json({
      message: result.message,
      appids: result.appids,
    })
  } catch (err) {
    console.error("Error triggering download:", err)
    res.status(500).json({ error: "Failed to trigger download" })
  }
}

export const ControllerGetDownloadStatus = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const status = await getDownloadStatus()
    res.status(200).json(status)
  } catch (err) {
    console.error("Error getting download status:", err)
    res.status(500).json({ error: "Failed to get download status" })
  }
}