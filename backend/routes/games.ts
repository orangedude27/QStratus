import express from "express"

import {
  ControllerGetAll,
  ControllerGetByID,
  ControllerScanSteam,
  ControllerGetDiscovered,
  ControllerGetOwnedSteamGames,
  ControllerClaimGame,
  ControllerCreateGame,
  ControllerDeleteGame,
} from "./gamesController.js"
import { requireAuth } from "../lib/requireAuth.js"

const router = express.Router()

router.get("/", ControllerGetAll)

router.post("/scan", requireAuth, ControllerScanSteam)

router.get("/discovered", ControllerGetDiscovered)

router.get("/steam/owned", requireAuth, ControllerGetOwnedSteamGames)

router.post("/discovered/:appid/claim", requireAuth, ControllerClaimGame)

router.post("/", requireAuth, ControllerCreateGame)

router.get("/:id", ControllerGetByID)

router.delete("/:id", requireAuth, ControllerDeleteGame)

export default router