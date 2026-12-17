import express from "express"

import {
  ControllerAdminCreateUser,
  ControllerAdminDeleteUser,
  ControllerAdminUpdateUser,
  ControllerBootstrap,
  ControllerCreateUser,
  ControllerGetAuthConfig,
  ControllerGetMe,
  ControllerGetUserByToken,
  ControllerGoogleAuth,
  ControllerListUsers,
  ControllerLoginLocal,
  ControllerPatchMe,
  ControllerPatchMeSteam,
  ControllerDeleteMeSteam,
  ControllerRegisterLocal,
  ControllerLogout,
} from "./authController.js"
import { requireAuth, requireAdmin } from "../lib/requireAuth.js"
import {
  loginRateLimiter,
  registerRateLimiter,
  generalRateLimiter,
} from "../lib/rateLimiter.js"

const router = express.Router()

router.get("/config", generalRateLimiter, ControllerGetAuthConfig)
router.post("/bootstrap", loginRateLimiter, ControllerBootstrap)
router.post("/google", generalRateLimiter, ControllerGoogleAuth)
router.post("/local/register", registerRateLimiter, ControllerRegisterLocal)
router.post("/local/login", loginRateLimiter, ControllerLoginLocal)
router.post("/create", generalRateLimiter, ControllerCreateUser)
router.get("/", generalRateLimiter, ControllerGetUserByToken)
router.post("/logout", generalRateLimiter, ControllerLogout)

// Self-service profile / password / preferences
router.get("/me", generalRateLimiter, ControllerGetMe)
router.patch("/me", generalRateLimiter, ControllerPatchMe)

// Self-service Steam credentials (encrypted at rest)
router.patch("/me/steam", generalRateLimiter, requireAuth, ControllerPatchMeSteam)
router.delete("/me/steam", generalRateLimiter, requireAuth, ControllerDeleteMeSteam)

// Admin user management
router.get("/users", generalRateLimiter, requireAuth, requireAdmin, ControllerListUsers)
router.post("/users", generalRateLimiter, requireAuth, requireAdmin, ControllerAdminCreateUser)
router.patch("/users/:id", generalRateLimiter, requireAuth, requireAdmin, ControllerAdminUpdateUser)
router.delete("/users/:id", generalRateLimiter, requireAuth, requireAdmin, ControllerAdminDeleteUser)

export default router