import { getBackendPath } from "@/lib/backend/getBackendPath"

// Must match AUTH_TOKEN_STORAGE_KEY in frontend/src/components/auth/AuthProvider.tsx
const AUTH_TOKEN_STORAGE_KEY = "stratus_auth_token"

const getAuthorizationHeaders = (): Record<string, string> => {
  if (typeof window === "undefined") {
    return {}
  }

  const token = window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export interface NodePayload {
  hostname: string
  version: string
  games: string[]
  sessions: string[]
  uptime: number
  cpu_load: number
  cpu_count: number
  ram_used: number
  ram_total: number
  disk_used: number
  disk_total: number
  temperature: number
}

export interface NodeHeartbeat {
  name: string
  last_heartbeat: number
  payload: NodePayload
}

export interface Session {
  start: number // unix timestamp
  node: string
  sessionId: string
  gameId: string
  width: number
  height: number
  userId: string
  userName: string
}

export async function getHeartbeat() {
  try {
    const response = await fetch(getBackendPath("/play/nodes"), {
      method: "GET",
      headers: {
        ...getAuthorizationHeaders(),
      },
      cache: "no-store",
    })

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Error body:", errorText);
      throw new Error(`HTTP error! Status: ${response.status}`);
    }

    const data: NodeHeartbeat[] = await response.json();
    return data;
  } catch (error) {

  }
}

// Alias kept for launcher UI readability.
export const getNodes = getHeartbeat

export async function getSessions() {
  console.log('here');
  try {
    const response = await fetch(getBackendPath("/play/sessions"), {
      method: "GET",
      headers: {
        ...getAuthorizationHeaders(),
      },
      cache: "no-store",
    })

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Error body:", errorText);
      throw new Error(`HTTP error! Status: ${response.status}`);
    }

    const data: Session[] = await response.json();
    return data;
  } catch (error) {

  }
}
