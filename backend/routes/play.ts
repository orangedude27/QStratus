import express from "express"

import { ControllerGetSessions, ControllerCreateSession, ControllerGetNodes} from "./playController.js"
import { requireAuth } from "../lib/requireAuth.js"

const router = express.Router()
//plan to add implement put for updating username.

router.get("/sessions", requireAuth, ControllerGetSessions)

router.post("/session", ControllerCreateSession)

router.get("/nodes", requireAuth, ControllerGetNodes)

export default router