import { GameType, DiscoveredGameType, ScanResult, OwnedSteamGame } from "../types"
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


export async function getGames() {
  try {
    const response = await fetch(getBackendPath("/games"), {
      method: "GET",
      headers: {
        
      },
      cache: "no-store",
    })

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Error body:", errorText);
      throw new Error(`HTTP error! Status: ${response.status}`);
    }

    const data: GameType[] = await response.json();

    return data;
  } catch (error) {
    
  }
}

export async function getGameById(id: string) {
  try {
    const response = await fetch(getBackendPath(`/games/${id}`), {
      method: "GET",
      headers: {
        
      },
      cache: "no-store",
    })

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Error body:", errorText);
      throw new Error(`HTTP error! Status: ${response.status}`);
    }

    const data: GameType = await response.json();
    if (!data) {
    throw new Error(`Game with id ${id} not found`)
    }
    return data;
  } catch (error) {
    return null;
  }
  
}

export async function scanSteamGames(): Promise<ScanResult | null> {
  try {
    const response = await fetch(getBackendPath("/games/scan"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...getAuthorizationHeaders(),
      },
      cache: "no-store",
    })

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Error scanning Steam library:", errorText);
      throw new Error(`HTTP error! Status: ${response.status}`);
    }

    const data: ScanResult = await response.json();
    return data;
  } catch (error) {
    console.error("Failed to scan Steam library:", error);
    return null;
  }
}

export async function getDiscoveredGames(): Promise<ScanResult | null> {
  try {
    const response = await fetch(getBackendPath("/games/discovered"), {
      method: "GET",
      headers: {
        
      },
      cache: "no-store",
    })

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Error fetching discovered games:", errorText);
      throw new Error(`HTTP error! Status: ${response.status}`);
    }

    const data: ScanResult = await response.json();
    return data;
  } catch (error) {
    console.error("Failed to fetch discovered games:", error);
    return null;
  }
}

export async function claimGame(appid: string): Promise<GameType | null> {
  try {
    const response = await fetch(getBackendPath(`/games/discovered/${appid}/claim`), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...getAuthorizationHeaders(),
      },
      cache: "no-store",
    })

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Error claiming game:", errorText);
      throw new Error(`HTTP error! Status: ${response.status}`);
    }

    const data: GameType = await response.json();
    return data;
  } catch (error) {
    console.error("Failed to claim game:", error);
    return null;
  }
}

export async function createManualGame(gameData: Partial<GameType>): Promise<GameType | null> {
  try {
    const response = await fetch(getBackendPath("/games"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...getAuthorizationHeaders(),
      },
      body: JSON.stringify(gameData),
      cache: "no-store",
    })

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Error creating game:", errorText);
      throw new Error(`HTTP error! Status: ${response.status}`);
    }

    const data: GameType = await response.json();
    return data;
  } catch (error) {
    console.error("Failed to create game:", error);
    return null;
  }
}

export async function deleteGame(gameId: string): Promise<boolean> {
  try {
    const response = await fetch(getBackendPath(`/games/${gameId}`), {
      method: "DELETE",
      headers: {
        ...getAuthorizationHeaders(),
      },
      cache: "no-store",
    })

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Error deleting game:", errorText);
      throw new Error(`HTTP error! Status: ${response.status}`);
    }

    const data = await response.json();
    return data.success === true;
  } catch (error) {
    console.error("Failed to delete game:", error);
    return false;
  }
}

export async function downloadGames(appids: number[], steamGuardCode?: string): Promise<{ success: boolean; message: string } | null> {
  try {
    const response = await fetch(getBackendPath("/games/download"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...getAuthorizationHeaders(),
      },
      body: JSON.stringify({
        appids,
        ...(steamGuardCode && steamGuardCode.trim() !== ""
          ? { steamGuardCode: steamGuardCode.trim() }
          : {}),
      }),
      cache: "no-store",
    })

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Error triggering download:", errorText);
      throw new Error(`HTTP error! Status: ${response.status}`);
    }

    const data = await response.json();
    return { success: true, message: data.message || "Download started" };
  } catch (error) {
    console.error("Failed to trigger download:", error);
    return { success: false, message: "Failed to trigger download" };
  }
}

export async function getOwnedSteamGames(): Promise<{
  games: OwnedSteamGame[]
  installedAppIds: number[]
} | null> {
  try {
    const response = await fetch(getBackendPath("/games/steam/owned"), {
      method: "GET",
      headers: {
        ...getAuthorizationHeaders(),
      },
      cache: "no-store",
    })

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Error fetching owned Steam games:", errorText);
      throw new Error(`HTTP error! Status: ${response.status}`);
    }

    const data = await response.json();
    const games = Array.isArray(data?.games) ? (data.games as OwnedSteamGame[]) : [];
    const installedAppIds = Array.isArray(data?.installedAppIds) ? (data.installedAppIds as number[]) : [];
    return { games, installedAppIds };
  } catch (error) {
    console.error("Failed to fetch owned Steam games:", error);
    return null;
  }
}

export async function getDownloadStatus(): Promise<{
  downloading: boolean
  appids: number[]
  completed: number[]
  failed: number[]
  progress: number
  error?: string
} | null> {
  try {
    const response = await fetch(getBackendPath("/games/download/status"), {
      method: "GET",
      headers: {
        ...getAuthorizationHeaders(),
      },
      cache: "no-store",
    })

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Error fetching download status:", errorText);
      throw new Error(`HTTP error! Status: ${response.status}`);
    }

    const data = await response.json();
    return data;
  } catch (error) {
    console.error("Failed to fetch download status:", error);
    return null;
  }
}
