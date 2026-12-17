export type GameType = {
  GameID: string;              // Partition key
  appid?: number;              // Steam AppID (for Steam games)
  source: 'steam' | 'non-steam' | 'manual' | 'seed';
  installdir?: string;         // Steam install directory
  developer: string;           // Developer name
  genres: string[];            // Genres (String array)
  lDescript: string;           // Long description
  s3: string[];                // S3 links (String array)
  sDescript: string;           // Short description
  title: string;               // Game title
};

export type DiscoveredGameType = {
  appid: number;
  name: string;
  installdir: string;
  sizeOnDisk: number;
  lastUpdated: number;
  stateFlags: number;
};

export type ScanResult = {
  discovered: DiscoveredGameType[];
  existing: GameType[];
};

export type DownloadStatus = {
  downloading: boolean;
  appid: number;
  progress: number;
  status: 'queued' | 'downloading' | 'complete' | 'error';
};

export type UserPreferences = {
  fps: number; // default 60 (15..120)
  bitrateMbps: number; // default 12 (1..50)
  pointerLockDefault: boolean; // default false
  muteAudio: boolean; // default false
  showHud: boolean; // default true
};

export type UserSteamSummary = {
  username: string;
  hasPassword: boolean;
  steamId: string;
  hasApiKey: boolean;
};

export type OwnedSteamGame = {
  appid: number;
  name: string;
  playtimeMinutes: number;
  headerUrl: string;
};

export type AuthUser = {
  UserID: string;
  Username: string;
  Email: string;
  AuthProvider?: 'google' | 'local';
  Role?: 'admin' | 'user';
  Preferences?: UserPreferences;
  Steam?: UserSteamSummary;
};

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  fps: 60,
  bitrateMbps: 12,
  pointerLockDefault: false,
  muteAudio: false,
  showHud: true,
};

/** Must match PREFS_STORAGE_KEY in frontend/src/components/auth/AuthProvider.tsx */
export const USER_PREFS_STORAGE_KEY = 'qstratus_user_prefs';

export function normalizeUserPreferences(
  input?: Partial<UserPreferences> | null,
): UserPreferences {
  const prefs = { ...DEFAULT_USER_PREFERENCES, ...(input ?? {}) };

  prefs.fps = clampNumber(prefs.fps, 15, 120, DEFAULT_USER_PREFERENCES.fps);
  prefs.bitrateMbps = clampNumber(
    prefs.bitrateMbps,
    1,
    50,
    DEFAULT_USER_PREFERENCES.bitrateMbps,
  );
  prefs.pointerLockDefault = Boolean(prefs.pointerLockDefault);
  prefs.muteAudio = Boolean(prefs.muteAudio);
  prefs.showHud = Boolean(prefs.showHud);

  return prefs;
}

export function readCachedUserPreferences(): UserPreferences | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(USER_PREFS_STORAGE_KEY);
    if (!raw) {
      return null;
    }

    return normalizeUserPreferences(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function cacheUserPreferences(prefs: UserPreferences): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.setItem(USER_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Storage may be unavailable; caching is best-effort.
  }
}

function clampNumber(value: number, min: number, max: number, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, Math.round(parsed)));
}
