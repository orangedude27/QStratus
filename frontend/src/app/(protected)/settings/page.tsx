"use client"

import { useEffect, useState } from "react"
import {
  CheckCircle2,
  CloudDownload,
  Crown,
  Gamepad2,
  ShieldAlert,
  Trash2,
  User as UserIcon,
  UserPlus,
  XCircle,
} from "lucide-react"

import { useAuth } from "@/components/auth/AuthProvider"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  adminCreateUser,
  adminDeleteUser,
  adminUpdateUser,
  clearMySteam,
  listUsers,
  updateMyProfile,
  updateMySteam,
} from "@/lib/actions/account"
import {
  DEFAULT_USER_PREFERENCES,
  normalizeUserPreferences,
  type AuthUser,
  type UserPreferences,
} from "@/lib/types"

type SettingsTab = "profile" | "stream" | "steam" | "users"

export default function SettingsPage() {
  const { user, refreshUser } = useAuth()

  if (!user) {
    return null
  }

  return (
    <div className='container mx-auto w-full max-w-4xl px-4 py-8 md:px-6'>
      <header className='mb-6'>
        <h1 className='text-2xl font-bold tracking-tight text-foreground'>
          Settings
        </h1>
        <p className='mt-1 text-sm text-muted-foreground'>
          Manage your account, stream defaults, and server users.
        </p>
      </header>

      <SettingsTabs user={user} onRefreshUser={refreshUser} />
    </div>
  )
}

function SettingsTabs({
  user,
  onRefreshUser,
}: Readonly<{
  user: AuthUser
  onRefreshUser: () => Promise<void>
}>) {
  const isAdmin = user.Role === "admin"
  const [tab, setTab] = useState<SettingsTab>("profile")

  useEffect(() => {
    // Read the query string directly so deep links like /settings?tab=steam
    // work without requiring a Suspense boundary around useSearchParams().
    const params = new URLSearchParams(window.location.search)
    const initial = params.get("tab")
    if (initial === "steam") {
      setTab("steam")
    }
  }, [])

  return (
    <>
      <div
        role='tablist'
        aria-label='Settings sections'
        className='inline-flex items-center gap-1 rounded-full border border-border/70 bg-muted/30 p-1'
      >
        <TabButton active={tab === "profile"} onClick={() => setTab("profile")}>
          <UserIcon className='mr-1.5 h-3.5 w-3.5' />
          Profile
        </TabButton>
        <TabButton active={tab === "stream"} onClick={() => setTab("stream")}>
          <Gamepad2 className='mr-1.5 h-3.5 w-3.5' />
          Stream Preferences
        </TabButton>
        <TabButton active={tab === "steam"} onClick={() => setTab("steam")}>
          <CloudDownload className='mr-1.5 h-3.5 w-3.5' />
          Steam
        </TabButton>
        {isAdmin && (
          <TabButton active={tab === "users"} onClick={() => setTab("users")}>
            <Crown className='mr-1.5 h-3.5 w-3.5' />
            Users
          </TabButton>
        )}
      </div>

      <div className='mt-5'>
        {tab === "profile" && (
          <ProfileTab user={user} onRefreshUser={onRefreshUser} />
        )}
        {tab === "stream" && (
          <StreamPreferencesTab user={user} onRefreshUser={onRefreshUser} />
        )}
        {tab === "steam" && (
          <SteamTab user={user} onRefreshUser={onRefreshUser} />
        )}
        {tab === "users" && isAdmin && <UsersTab user={user} />}
      </div>
    </>
  )
}

function TabButton({
  active,
  onClick,
  children,
}: Readonly<{
  active: boolean
  onClick: () => void
  children: React.ReactNode
}>) {
  return (
    <button
      type='button'
      role='tab'
      aria-selected={active}
      onClick={onClick}
      className={
        "inline-flex items-center rounded-full px-4 py-1.5 text-sm font-medium transition-colors " +
        (active
          ? "bg-background text-foreground shadow-sm"
          : "text-muted-foreground hover:text-foreground")
      }
    >
      {children}
    </button>
  )
}

function Card({
  title,
  description,
  children,
}: Readonly<{
  title: string
  description?: string
  children: React.ReactNode
}>) {
  return (
    <section className='rounded-2xl border border-border/70 bg-card/50 p-5 md:p-6'>
      <h2 className='text-base font-semibold text-foreground'>{title}</h2>
      {description && (
        <p className='mt-1 text-sm text-muted-foreground'>{description}</p>
      )}
      <div className='mt-4'>{children}</div>
    </section>
  )
}

function Banner({
  kind,
  message,
}: Readonly<{
  kind: "success" | "error"
  message: string
}>) {
  const Icon = kind === "success" ? CheckCircle2 : XCircle

  return (
    <div
      role='status'
      className={
        "mt-4 flex items-center gap-2 rounded-lg border px-3 py-2 text-sm " +
        (kind === "success"
          ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-300"
          : "border-red-400/30 bg-red-500/10 text-red-300")
      }
    >
      <Icon className='h-4 w-4 shrink-0' />
      <span>{message}</span>
    </div>
  )
}

function ProfileTab({
  user,
  onRefreshUser,
}: Readonly<{
  user: AuthUser
  onRefreshUser: () => Promise<void>
}>) {
  const [username, setUsername] = useState(user.Username)
  const [email, setEmail] = useState(user.Email)
  const [savingProfile, setSavingProfile] = useState(false)
  const [profileBanner, setProfileBanner] = useState<{
    kind: "success" | "error"
    message: string
  } | null>(null)

  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [savingPassword, setSavingPassword] = useState(false)
  const [passwordBanner, setPasswordBanner] = useState<{
    kind: "success" | "error"
    message: string
  } | null>(null)

  const isGoogleUser = user.AuthProvider === "google"
  const canChangePassword = !isGoogleUser

  const handleSaveProfile = async () => {
    setSavingProfile(true)
    setProfileBanner(null)

    try {
      await updateMyProfile({ username, email })
      await onRefreshUser()
      setProfileBanner({ kind: "success", message: "Profile saved." })
    } catch (error) {
      setProfileBanner({
        kind: "error",
        message:
          error instanceof Error ? error.message : "Failed to save profile.",
      })
    } finally {
      setSavingProfile(false)
    }
  }

  const handleChangePassword = async () => {
    if (newPassword.length < 8) {
      setPasswordBanner({
        kind: "error",
        message: "New password must be at least 8 characters.",
      })
      return
    }

    if (newPassword !== confirmPassword) {
      setPasswordBanner({
        kind: "error",
        message: "New passwords do not match.",
      })
      return
    }

    setSavingPassword(true)
    setPasswordBanner(null)

    try {
      await updateMyProfile({ currentPassword, newPassword })
      setCurrentPassword("")
      setNewPassword("")
      setConfirmPassword("")
      setPasswordBanner({ kind: "success", message: "Password updated." })
    } catch (error) {
      setPasswordBanner({
        kind: "error",
        message:
          error instanceof Error ? error.message : "Failed to update password.",
      })
    } finally {
      setSavingPassword(false)
    }
  }

  return (
    <div className='flex flex-col gap-5'>
      <Card title='Account'>
        <div className='flex flex-wrap items-center gap-2'>
          <RoleBadge role={user.Role} />
          <span className='inline-flex items-center rounded-full border border-border/70 bg-muted/40 px-2.5 py-0.5 text-xs font-medium text-muted-foreground'>
            {user.AuthProvider === "google" ? "Google" : "Local"} account
          </span>
        </div>
      </Card>

      <Card
        title='Profile'
        description='Update how your account appears on QStratus.'
      >
        <div className='grid gap-4 sm:grid-cols-2'>
          <div className='grid gap-1.5'>
            <Label htmlFor='settings-username'>Username</Label>
            <Input
              id='settings-username'
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete='username'
            />
          </div>
          <div className='grid gap-1.5'>
            <Label htmlFor='settings-email'>Email</Label>
            <Input
              id='settings-email'
              type='email'
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete='email'
            />
          </div>
        </div>

        <Button
          className='mt-4'
          size='sm'
          disabled={savingProfile}
          onClick={handleSaveProfile}
        >
          {savingProfile ? "Saving…" : "Save Profile"}
        </Button>

        {profileBanner && (
          <Banner kind={profileBanner.kind} message={profileBanner.message} />
        )}
      </Card>

      {canChangePassword && (
        <Card
          title='Change Password'
          description='Set a new password for local sign-in.'
        >
          <div className='grid gap-4'>
            <div className='grid gap-1.5 sm:max-w-sm'>
              <Label htmlFor='current-password'>Current Password</Label>
              <Input
                id='current-password'
                type='password'
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                autoComplete='current-password'
              />
            </div>
            <div className='grid gap-1.5 sm:max-w-sm'>
              <Label htmlFor='new-password'>New Password</Label>
              <Input
                id='new-password'
                type='password'
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete='new-password'
                placeholder='At least 8 characters'
              />
            </div>
            <div className='grid gap-1.5 sm:max-w-sm'>
              <Label htmlFor='confirm-password'>Confirm New Password</Label>
              <Input
                id='confirm-password'
                type='password'
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                autoComplete='new-password'
              />
            </div>
          </div>

          <Button
            className='mt-4'
            size='sm'
            variant='outline'
            disabled={savingPassword}
            onClick={handleChangePassword}
          >
            {savingPassword ? "Updating…" : "Update Password"}
          </Button>

          {passwordBanner && (
            <Banner
              kind={passwordBanner.kind}
              message={passwordBanner.message}
            />
          )}
        </Card>
      )}
    </div>
  )
}

function RoleBadge({
  role,
}: Readonly<{
  role?: "admin" | "user"
}>) {
  const isAdmin = role === "admin"

  return (
    <span
      className={
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold " +
        (isAdmin
          ? "border-amber-400/30 bg-amber-500/15 text-amber-300"
          : "border-border/70 bg-muted/40 text-muted-foreground")
      }
    >
      {isAdmin ? (
        <Crown className='h-3 w-3' />
      ) : (
        <UserIcon className='h-3 w-3' />
      )}
      {isAdmin ? "Admin" : "User"}
    </span>
  )
}

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: Readonly<{
  label: string
  hint?: string
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
}>) {
  return (
    <label
      className={
        "flex items-start justify-between gap-4 rounded-xl border border-border/60 bg-muted/20 px-4 py-3 " +
        (disabled ? "opacity-60" : "cursor-pointer")
      }
    >
      <span>
        <span className='block text-sm font-medium text-foreground'>
          {label}
        </span>
        {hint && (
          <span className='mt-0.5 block text-xs text-muted-foreground'>
            {hint}
          </span>
        )}
      </span>
      <input
        type='checkbox'
        role='switch'
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className={
          "relative mt-0.5 inline-flex h-5 w-9 shrink-0 cursor-pointer appearance-none items-center rounded-full transition-colors " +
          "before:absolute before:left-0.5 before:top-0.5 before:h-4 before:w-4 before:rounded-full before:bg-white before:shadow before:transition-transform " +
          "outline-none focus-visible:ring-2 focus-visible:ring-ring checked:before:translate-x-4 " +
          (checked ? "bg-emerald-500" : "bg-muted-foreground/30")
        }
      />
    </label>
  )
}

function StreamPreferencesTab({
  user,
  onRefreshUser,
}: Readonly<{
  user: AuthUser
  onRefreshUser: () => Promise<void>
}>) {
  const [prefs, setPrefs] = useState<UserPreferences>(() =>
    normalizeUserPreferences(user.Preferences ?? DEFAULT_USER_PREFERENCES),
  )
  const [saving, setSaving] = useState(false)
  const [banner, setBanner] = useState<{
    kind: "success" | "error"
    message: string
  } | null>(null)

  useEffect(() => {
    setPrefs(normalizeUserPreferences(user.Preferences ?? DEFAULT_USER_PREFERENCES))
  }, [user.Preferences])

  const handleSave = async () => {
    setSaving(true)
    setBanner(null)

    try {
      await updateMyProfile({ preferences: prefs })
      await onRefreshUser()
      setBanner({
        kind: "success",
        message: "Stream preferences saved to your account.",
      })
    } catch (error) {
      setBanner({
        kind: "error",
        message:
          error instanceof Error
            ? error.message
            : "Failed to save stream preferences.",
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className='flex flex-col gap-5'>
      <Card
        title='Stream Preferences'
        description='Defaults applied when your game sessions start.'
      >
        <div className='grid gap-4'>
          <div className='grid gap-1.5'>
            <Label>Target FPS</Label>
            <div className='inline-flex w-fit items-center gap-1 rounded-full border border-border/70 bg-muted/30 p-1'>
              {[30, 60].map((fps) => (
                <button
                  key={fps}
                  type='button'
                  aria-pressed={prefs.fps === fps}
                  onClick={() => setPrefs({ ...prefs, fps })}
                  className={
                    "rounded-full px-4 py-1.5 text-sm font-medium transition-colors " +
                    (prefs.fps === fps
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground")
                  }
                >
                  {fps} FPS
                </button>
              ))}
            </div>
          </div>

          <div className='grid gap-1.5'>
            <div className='flex items-center justify-between'>
              <Label htmlFor='bitrate-slider'>Target Bitrate</Label>
              <span className='text-sm font-medium text-foreground'>
                {prefs.bitrateMbps} Mbps
              </span>
            </div>
            <input
              id='bitrate-slider'
              type='range'
              min={2}
              max={30}
              step={1}
              value={prefs.bitrateMbps}
              onChange={(event) =>
                setPrefs({ ...prefs, bitrateMbps: Number(event.target.value) })
              }
              className='w-full accent-emerald-500'
            />
            <div className='flex justify-between text-xs text-muted-foreground'>
              <span>2 Mbps</span>
              <span>30 Mbps</span>
            </div>
          </div>

          <div className='grid gap-2'>
            <ToggleRow
              label='Default to Pointer Lock (relative mouse)'
              hint='Capture the mouse for FPS-style games. Keep off for cursor games like Factorio.'
              checked={prefs.pointerLockDefault}
              onChange={(checked) =>
                setPrefs({ ...prefs, pointerLockDefault: checked })
              }
            />
            <ToggleRow
              label='Mute stream audio by default'
              checked={prefs.muteAudio}
              onChange={(checked) => setPrefs({ ...prefs, muteAudio: checked })}
            />
            <ToggleRow
              label='Show in-stream HUD bar by default'
              checked={prefs.showHud}
              onChange={(checked) => setPrefs({ ...prefs, showHud: checked })}
            />
          </div>
        </div>

        <Button className='mt-4' size='sm' disabled={saving} onClick={handleSave}>
          {saving ? "Saving…" : "Save Preferences"}
        </Button>

        {banner && <Banner kind={banner.kind} message={banner.message} />}
      </Card>

      <Card title='How these settings apply'>
        <ul className='list-disc space-y-1.5 pl-5 text-sm text-muted-foreground'>
          <li>
            FPS and bitrate are saved to your account for future/configured
            sessions.
          </li>
          <li>
            Pointer Lock, Mute, and HUD preferences apply immediately when a
            stream starts.
          </li>
        </ul>
      </Card>
    </div>
  )
}

function SteamTab({
  user,
  onRefreshUser,
}: Readonly<{
  user: AuthUser
  onRefreshUser: () => Promise<void>
}>) {
  const steam = user.Steam

  const [steamUsername, setSteamUsername] = useState(steam?.username ?? "")
  const [steamPassword, setSteamPassword] = useState("")
  const [steamId, setSteamId] = useState(steam?.steamId ?? "")
  const [apiKey, setApiKey] = useState("")
  const [saving, setSaving] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [banner, setBanner] = useState<{
    kind: "success" | "error"
    message: string
  } | null>(null)

  useEffect(() => {
    setSteamUsername(user.Steam?.username ?? "")
    setSteamId(user.Steam?.steamId ?? "")
  }, [user.Steam?.username, user.Steam?.steamId])

  const handleSave = async () => {
    setSaving(true)
    setBanner(null)

    try {
      // Empty password/apiKey fields are omitted so previously saved secrets
      // stay intact on the server.
      await updateMySteam({
        username: steamUsername.trim(),
        ...(steamPassword !== "" ? { password: steamPassword } : {}),
        steamId: steamId.trim(),
        ...(apiKey !== "" ? { apiKey } : {}),
      })
      setSteamPassword("")
      setApiKey("")
      await onRefreshUser()
      setBanner({ kind: "success", message: "Steam settings saved." })
    } catch (error) {
      setBanner({
        kind: "error",
        message:
          error instanceof Error
            ? error.message
            : "Failed to save Steam settings.",
      })
    } finally {
      setSaving(false)
    }
  }

  const handleClear = async () => {
    setClearing(true)
    setBanner(null)

    try {
      await clearMySteam()
      setSteamPassword("")
      setApiKey("")
      setConfirmClear(false)
      await onRefreshUser()
      setBanner({ kind: "success", message: "Steam credentials cleared." })
    } catch (error) {
      setBanner({
        kind: "error",
        message:
          error instanceof Error ? error.message : "Failed to clear Steam credentials.",
      })
    } finally {
      setClearing(false)
    }
  }

  return (
    <div className='flex flex-col gap-5'>
      <Card
        title='Steam Account (SteamCMD Downloads)'
        description={
          steam?.username
            ? `Downloads run anonymously as "${steam.username}".`
            : "Credentials used by the server to run SteamCMD downloads on your behalf."
        }
      >
        <div className='grid gap-4'>
          <div className='grid gap-1.5 sm:max-w-sm'>
            <Label htmlFor='steam-username'>Steam Username</Label>
            <Input
              id='steam-username'
              value={steamUsername}
              onChange={(event) => setSteamUsername(event.target.value)}
              autoComplete='off'
              placeholder='Steam login name'
            />
          </div>
          <div className='grid gap-1.5 sm:max-w-sm'>
            <Label htmlFor='steam-password'>Steam Password</Label>
            <Input
              id='steam-password'
              type='password'
              value={steamPassword}
              onChange={(event) => setSteamPassword(event.target.value)}
              autoComplete='new-password'
              placeholder={
                steam?.hasPassword
                  ? "Saved — leave blank to keep"
                  : "Enter Steam password"
              }
            />
          </div>
        </div>

        <p className='mt-3 text-xs text-muted-foreground'>
          Passwords and API keys are encrypted at rest on the server and never
          sent back to the browser.
        </p>
        <p className='mt-1.5 text-xs text-muted-foreground'>
          If your account uses Steam Guard, approve the sign-in in the Steam
          Mobile App or enter the 2FA code in Discover when starting a
          download.
        </p>
      </Card>

      <Card
        title='Steam Web API (Optional — Browse Owned Games)'
        description='Lets QStratus list the games owned on your Steam account so you can pick them in Discover.'
      >
        <div className='grid gap-4'>
          <div className='grid gap-1.5 sm:max-w-sm'>
            <Label htmlFor='steam-steamid'>64-bit SteamID</Label>
            <Input
              id='steam-steamid'
              value={steamId}
              onChange={(event) => setSteamId(event.target.value)}
              autoComplete='off'
              placeholder='76561198000000000'
            />
            <p className='text-xs text-muted-foreground'>
              Find your 64-bit SteamID at{" "}
              <a
                href='https://steamid.io'
                target='_blank'
                rel='noopener noreferrer'
                className='underline underline-offset-2 hover:text-foreground'
              >
                steamid.io
              </a>{" "}
              or in your Steam Account Details.
            </p>
          </div>
          <div className='grid gap-1.5 sm:max-w-sm'>
            <Label htmlFor='steam-api-key'>Steam Web API Key</Label>
            <Input
              id='steam-api-key'
              type='password'
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              autoComplete='new-password'
              placeholder={
                steam?.hasApiKey
                  ? "Saved — leave blank to keep"
                  : "Enter Steam Web API key"
              }
            />
            <p className='text-xs text-muted-foreground'>
              Get a key at{" "}
              <a
                href='https://steamcommunity.com/dev/apikey'
                target='_blank'
                rel='noopener noreferrer'
                className='underline underline-offset-2 hover:text-foreground'
              >
                steamcommunity.com/dev/apikey
              </a>
              .
            </p>
          </div>
        </div>
      </Card>

      <div className='flex flex-wrap items-center gap-2'>
        <Button size='sm' disabled={saving || clearing} onClick={handleSave}>
          {saving ? "Saving…" : "Save Steam Settings"}
        </Button>

        {(steam?.username || steam?.hasPassword || steam?.steamId || confirmClear) &&
          (confirmClear ? (
            <>
              <Button
                size='sm'
                variant='destructive'
                disabled={saving || clearing}
                onClick={handleClear}
              >
                {clearing ? "Clearing…" : "Confirm Clear"}
              </Button>
              <Button
                size='sm'
                variant='ghost'
                disabled={saving || clearing}
                onClick={() => setConfirmClear(false)}
              >
                Cancel
              </Button>
            </>
          ) : (
            <Button
              size='sm'
              variant='outline'
              disabled={saving || clearing}
              onClick={() => setConfirmClear(true)}
            >
              <Trash2 className='mr-1.5 h-3.5 w-3.5' />
              Clear Credentials
            </Button>
          ))}
      </div>

      {banner && <Banner kind={banner.kind} message={banner.message} />}
    </div>
  )
}

function UsersTab({ user }: Readonly<{ user: AuthUser }>) {
  const [users, setUsers] = useState<AuthUser[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [banner, setBanner] = useState<{
    kind: "success" | "error"
    message: string
  } | null>(null)
  const [creating, setCreating] = useState(false)
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [newUsername, setNewUsername] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [newEmail, setNewEmail] = useState("")
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const loadUsers = async () => {
    try {
      const data = await listUsers()
      setUsers(data)
    } catch (error) {
      setBanner({
        kind: "error",
        message:
          error instanceof Error ? error.message : "Failed to load users.",
      })
      setUsers([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadUsers()
  }, [])

  const handleCreate = async () => {
    setCreating(true)
    setBanner(null)

    try {
      const created = await adminCreateUser(
        newUsername,
        newPassword,
        newEmail.trim() || undefined,
      )
      setUsers((previous) => [...(previous ?? []), created])
      setNewUsername("")
      setNewPassword("")
      setNewEmail("")
      setShowCreateForm(false)
      setBanner({ kind: "success", message: `User "${created.Username}" created.` })
    } catch (error) {
      setBanner({
        kind: "error",
        message:
          error instanceof Error ? error.message : "Failed to create user.",
      })
    } finally {
      setCreating(false)
    }
  }

  const handleRoleToggle = async (target: AuthUser) => {
    setBanner(null)

    try {
      const nextRole = target.Role === "admin" ? "user" : "admin"
      const updated = await adminUpdateUser(target.UserID, { role: nextRole })
      setUsers((previous) =>
        (previous ?? []).map((entry) =>
          entry.UserID === updated.UserID ? updated : entry,
        ),
      )
    } catch (error) {
      setBanner({
        kind: "error",
        message:
          error instanceof Error
            ? error.message
            : "Failed to update user role.",
      })
    }
  }

  const handleDelete = async (target: AuthUser) => {
    setBanner(null)

    try {
      await adminDeleteUser(target.UserID)
      setUsers((previous) =>
        (previous ?? []).filter((entry) => entry.UserID !== target.UserID),
      )
      setConfirmDeleteId(null)
      setBanner({ kind: "success", message: `User "${target.Username}" deleted.` })
    } catch (error) {
      setBanner({
        kind: "error",
        message:
          error instanceof Error ? error.message : "Failed to delete user.",
      })
    }
  }

  return (
    <div className='flex flex-col gap-5'>
      <Card
        title='Users'
        description='Manage accounts that can sign in to this server.'
      >
        <div className='mb-4 flex items-center justify-between gap-2'>
          <p className='text-sm text-muted-foreground'>
            {users === null
              ? "Loading users…"
              : `${users.length} ${users.length === 1 ? "user" : "users"}`}
          </p>
          <Button
            size='sm'
            variant='outline'
            onClick={() => setShowCreateForm((previous) => !previous)}
          >
            <UserPlus className='mr-1.5 h-3.5 w-3.5' />
            Create User
          </Button>
        </div>

        {showCreateForm && (
          <div className='mb-4 grid gap-3 rounded-xl border border-border/60 bg-muted/20 p-4 sm:grid-cols-3'>
            <div className='grid gap-1.5'>
              <Label htmlFor='new-username'>Username</Label>
              <Input
                id='new-username'
                value={newUsername}
                onChange={(event) => setNewUsername(event.target.value)}
                autoComplete='off'
              />
            </div>
            <div className='grid gap-1.5'>
              <Label htmlFor='new-user-password'>Password</Label>
              <Input
                id='new-user-password'
                type='password'
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete='new-password'
              />
            </div>
            <div className='grid gap-1.5'>
              <Label htmlFor='new-user-email'>Email (optional)</Label>
              <Input
                id='new-user-email'
                type='email'
                value={newEmail}
                onChange={(event) => setNewEmail(event.target.value)}
                autoComplete='off'
              />
            </div>
            <div className='sm:col-span-3'>
              <Button
                size='sm'
                disabled={creating || !newUsername || newPassword.length < 8}
                onClick={handleCreate}
              >
                {creating ? "Creating…" : "Create User"}
              </Button>
            </div>
          </div>
        )}

        {users === null ? (
          <p className='py-6 text-center text-sm text-muted-foreground'>
            {loading ? "Loading users…" : ""}
          </p>
        ) : users.length === 0 ? (
          <div className='flex flex-col items-center gap-3 rounded-xl border border-dashed border-border/70 bg-card/30 px-6 py-10 text-center'>
            <ShieldAlert className='h-6 w-6 text-muted-foreground' />
            <p className='text-sm text-muted-foreground'>No users found.</p>
          </div>
        ) : (
          <div className='overflow-x-auto rounded-xl border border-border/60'>
            <table className='w-full text-sm'>
              <thead>
                <tr className='border-b border-border/60 bg-muted/30 text-left text-xs uppercase tracking-wide text-muted-foreground'>
                  <th className='px-4 py-2.5 font-medium'>Username</th>
                  <th className='px-4 py-2.5 font-medium'>Email</th>
                  <th className='px-4 py-2.5 font-medium'>Provider</th>
                  <th className='px-4 py-2.5 font-medium'>Role</th>
                  <th className='px-4 py-2.5 text-right font-medium'>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((entry) => {
                  const isSelf = entry.UserID === user.UserID

                  return (
                    <tr
                      key={entry.UserID}
                      className='border-b border-border/40 last:border-b-0'
                    >
                      <td className='px-4 py-2.5'>
                        <span className='inline-flex items-center gap-2 font-medium text-foreground'>
                          {entry.Username}
                          {isSelf && (
                            <span className='rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300'>
                              You
                            </span>
                          )}
                        </span>
                      </td>
                      <td className='px-4 py-2.5 text-muted-foreground'>
                        {entry.Email || "—"}
                      </td>
                      <td className='px-4 py-2.5 text-muted-foreground'>
                        {entry.AuthProvider === "google" ? "Google" : "Local"}
                      </td>
                      <td className='px-4 py-2.5'>
                        <RoleBadge role={entry.Role} />
                      </td>
                      <td className='px-4 py-2.5'>
                        <div className='flex items-center justify-end gap-2'>
                          <Button
                            size='sm'
                            variant='outline'
                            disabled={isSelf}
                            onClick={() => handleRoleToggle(entry)}
                          >
                            {entry.Role === "admin" ? "Make User" : "Make Admin"}
                          </Button>

                          {confirmDeleteId === entry.UserID ? (
                            <>
                              <Button
                                size='sm'
                                variant='destructive'
                                disabled={isSelf}
                                onClick={() => handleDelete(entry)}
                              >
                                Confirm
                              </Button>
                              <Button
                                size='sm'
                                variant='ghost'
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                Cancel
                              </Button>
                            </>
                          ) : (
                            <Button
                              size='sm'
                              variant='ghost'
                              disabled={isSelf}
                              onClick={() => setConfirmDeleteId(entry.UserID)}
                            >
                              <Trash2 className='mr-1.5 h-3.5 w-3.5' />
                              Delete
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {banner && <Banner kind={banner.kind} message={banner.message} />}
      </Card>
    </div>
  )
}