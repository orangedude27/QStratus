import { getBackendPath } from "@/lib/backend/getBackendPath"
import type { AuthUser, UserPreferences } from "@/lib/types"

// Must match AUTH_TOKEN_STORAGE_KEY in frontend/src/components/auth/AuthProvider.tsx
const AUTH_TOKEN_STORAGE_KEY = "stratus_auth_token"

const getAuthorizationHeaders = (): Record<string, string> => {
  if (typeof window === "undefined") {
    return {}
  }

  const token = window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export type UpdateMyProfilePayload = {
  username?: string
  email?: string
  preferences?: Partial<UserPreferences>
  currentPassword?: string
  newPassword?: string
}

export type AdminUpdateUserPayload = {
  role?: "admin" | "user"
  newPassword?: string
}

async function parseJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null)
}

async function ensureOk(response: Response, payload: unknown, fallback: string) {
  if (response.ok) {
    return
  }

  throw new Error(getErrorMessage(payload, fallback))
}

const getErrorMessage = (payload: unknown, fallback: string): string => {
  if (
    payload &&
    typeof payload === "object" &&
    "error" in payload &&
    typeof payload.error === "string"
  ) {
    return payload.error
  }

  return fallback
}

const getUserFromPayload = (payload: unknown): AuthUser | null => {
  if (
    payload &&
    typeof payload === "object" &&
    "user" in payload &&
    payload.user &&
    typeof payload.user === "object"
  ) {
    return payload.user as AuthUser
  }

  if (
    payload &&
    typeof payload === "object" &&
    "UserID" in payload &&
    typeof (payload as { UserID?: unknown }).UserID === "string"
  ) {
    return payload as AuthUser
  }

  return null
}

export async function updateMyProfile(
  payload: UpdateMyProfilePayload,
): Promise<AuthUser> {
  const response = await fetch(getBackendPath("/auth/me"), {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...getAuthorizationHeaders(),
    },
    body: JSON.stringify(payload),
  })

  const data = await parseJson(response)
  await ensureOk(response, data, "Request failed")

  const user = getUserFromPayload(data)
  if (!user) {
    throw new Error("Updated user missing from response")
  }

  return user
}

export async function updateMySteam(payload: {
  username?: string
  password?: string | null
  steamId?: string
  apiKey?: string | null
}): Promise<AuthUser> {
  const response = await fetch(getBackendPath("/auth/me/steam"), {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...getAuthorizationHeaders(),
    },
    body: JSON.stringify(payload),
  })

  const data = await parseJson(response)
  await ensureOk(response, data, "Request failed")

  const user = getUserFromPayload(data)
  if (!user) {
    throw new Error("Updated user missing from response")
  }

  return user
}

export async function clearMySteam(): Promise<AuthUser> {
  const response = await fetch(getBackendPath("/auth/me/steam"), {
    method: "DELETE",
    headers: getAuthorizationHeaders(),
  })

  const data = await parseJson(response)
  await ensureOk(response, data, "Request failed")

  const user = getUserFromPayload(data)
  if (!user) {
    throw new Error("Updated user missing from response")
  }

  return user
}

export async function listUsers(): Promise<AuthUser[]> {
  const response = await fetch(getBackendPath("/auth/users"), {
    method: "GET",
    headers: getAuthorizationHeaders(),
    cache: "no-store",
  })

  const data = await parseJson(response)
  await ensureOk(response, data, "Request failed")

  if (Array.isArray(data)) {
    return data as AuthUser[]
  }

  if (
    data &&
    typeof data === "object" &&
    "users" in data &&
    Array.isArray((data as { users?: unknown }).users)
  ) {
    return (data as { users: AuthUser[] }).users
  }

  throw new Error("User list missing from response")
}

export async function adminUpdateUser(
  userId: string,
  payload: AdminUpdateUserPayload,
): Promise<AuthUser> {
  const response = await fetch(getBackendPath(`/auth/users/${userId}`), {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...getAuthorizationHeaders(),
    },
    body: JSON.stringify(payload),
  })

  const data = await parseJson(response)
  await ensureOk(response, data, "Request failed")

  const user = getUserFromPayload(data)
  if (!user) {
    throw new Error("Updated user missing from response")
  }

  return user
}

export async function adminDeleteUser(
  userId: string,
): Promise<{ deleted: true; userId: string }> {
  const response = await fetch(getBackendPath(`/auth/users/${userId}`), {
    method: "DELETE",
    headers: getAuthorizationHeaders(),
  })

  const data = await parseJson(response)
  await ensureOk(response, data, "Request failed")

  return { deleted: true, userId }
}

export async function adminCreateUser(
  username: string,
  password: string,
  email?: string,
): Promise<AuthUser> {
  const response = await fetch(getBackendPath("/auth/local/register"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthorizationHeaders(),
    },
    body: JSON.stringify({ username, password, ...(email ? { email } : {}) }),
  })

  const data = await parseJson(response)
  await ensureOk(response, data, "Request failed")

  const user = getUserFromPayload(data)
  if (!user) {
    throw new Error("Created user missing from response")
  }

  return user
}