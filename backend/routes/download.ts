import { Router } from "express"

import {
  ControllerTriggerDownload,
  ControllerGetDownloadStatus,
} from "./downloadController.js"
import { requireAuth } from "../lib/requireAuth.js"

const router = Router()

router.post("/download", requireAuth, ControllerTriggerDownload)
router.get("/download/status", requireAuth, ControllerGetDownloadStatus)

export default router