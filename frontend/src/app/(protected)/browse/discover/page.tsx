"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { RefreshCw, Plus, Download, CloudDownload, Library, ExternalLink, ShieldCheck } from "lucide-react"

import { ControllerNavigationBoundary } from "@/components/controller-navigation-boundary"
import { CardContent, CardTitle, CardDescription } from "@/components/ui/card"
import { HoverCard } from "@/components/ui/hover-card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { toast } from "@/hooks/use-toast"
import { DownloadProgress } from "@/components/download-progress"
import { useAuth } from "@/components/auth/AuthProvider"
import GameCover from "@/components/GameCover"

import { scanSteamGames, getDiscoveredGames, claimGame, downloadGames, getOwnedSteamGames } from "@/lib/actions/games"
import { isStaticExport } from "@/lib/static-export"
import { GameType, DiscoveredGameType, ScanResult, OwnedSteamGame } from "@/lib/types"

export default function Discover() {
  const { user } = useAuth()
  const [discovered, setDiscovered] = useState<DiscoveredGameType[]>([])
  const [existing, setExisting] = useState<GameType[]>([])
  const [loading, setLoading] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [downloadAppIds, setDownloadAppIds] = useState<number[]>([])
  const [claimedAppIds, setClaimedAppIds] = useState<Set<string>>(new Set())

  const [appIdInput, setAppIdInput] = useState("")
  const [guardCode, setGuardCode] = useState("")

  const [ownedGames, setOwnedGames] = useState<OwnedSteamGame[] | null>(null)
  const [installedAppIds, setInstalledAppIds] = useState<number[]>([])
  const [loadingOwned, setLoadingOwned] = useState(false)
  const [ownedError, setOwnedError] = useState<string | null>(null)
  const [ownedFilter, setOwnedFilter] = useState("")

  const steam = user?.Steam
  const steamApiReady = Boolean(steam?.steamId && steam?.hasApiKey)

  useEffect(() => {
    if (isStaticExport) return
    loadDiscovered()
  }, [])

  async function loadDiscovered() {
    setLoading(true)
    try {
      const result = await getDiscoveredGames()
      if (result) {
        setDiscovered(result.discovered)
        setExisting(result.existing)
        setClaimedAppIds(new Set(result.existing.map((g) => g.appid?.toString() || "")))
      }
    } catch (err) {
      toast({
        title: "Failed to load discovered games",
        description: "Please try again later.",
        variant: "destructive",
      })
    } finally {
      setLoading(false)
    }
  }

  async function handleScan() {
    setScanning(true)
    try {
      const result = await scanSteamGames()
      if (result) {
        setDiscovered(result.discovered)
        setExisting(result.existing)
        setClaimedAppIds(new Set(result.existing.map((g) => g.appid?.toString() || "")))
        toast({
          title: "Scan complete",
          description: `Found ${result.discovered.length} new games, ${result.existing.length} already in catalog.`,
        })
      }
    } catch (err) {
      toast({
        title: "Scan failed",
        description: "Could not scan Steam library. Make sure the library path is configured.",
        variant: "destructive",
      })
    } finally {
      setScanning(false)
    }
  }

  async function handleClaim(appid: string) {
    try {
      const game = await claimGame(appid)
      if (game) {
        setDiscovered((prev) => prev.filter((g) => g.appid.toString() !== appid))
        setExisting((prev) => [...prev, game])
        setClaimedAppIds((prev) => new Set([...prev, appid]))
        toast({
          title: "Game added to catalog",
          description: `${game.title} has been added to your library.`,
        })
      }
    } catch (err) {
      toast({
        title: "Failed to claim game",
        description: "Please try again later.",
        variant: "destructive",
      })
    }
  }

  async function handleDownload(appids: number[], steamGuardCode?: string): Promise<boolean> {
    if (appids.length === 0) return false
    setDownloading(true)
    setDownloadAppIds((prev) => [...prev, ...appids.filter((id) => !prev.includes(id))])
    try {
      const result = await downloadGames(appids, steamGuardCode)
      if (!result || !result.success) {
        toast({
          title: "Download failed",
          description: result?.message || "Could not start download. Make sure SteamCMD is enabled in your deployment.",
          variant: "destructive",
        })
        setDownloadAppIds((prev) => prev.filter((id) => !appids.includes(id)))
        return false
      }
      toast({
        title: "Download started",
        description: `Downloading ${appids.length} game${appids.length > 1 ? "s" : ""}...`,
      })
      return true
    } catch (err) {
      toast({
        title: "Download failed",
        description: "Could not start download. Make sure SteamCMD is enabled in your deployment.",
        variant: "destructive",
      })
      setDownloadAppIds((prev) => prev.filter((id) => !appids.includes(id)))
      return false
    } finally {
      setDownloading(false)
    }
  }

  async function handleDownloadByAppId() {
    const appid = Number(appIdInput.trim())
    if (!Number.isInteger(appid) || appid <= 0) {
      toast({
        title: "Invalid Steam AppID",
        description: "Enter a positive integer AppID (for example 427520).",
        variant: "destructive",
      })
      return
    }

    const ok = await handleDownload([appid], guardCode.trim() || undefined)
    if (ok) {
      setGuardCode("")
    }
  }

  async function handleLoadOwned() {
    setLoadingOwned(true)
    setOwnedError(null)
    try {
      const result = await getOwnedSteamGames()
      if (result) {
        setOwnedGames(result.games)
        setInstalledAppIds(result.installedAppIds)
      } else {
        setOwnedError("Failed to load your Steam library. Check your SteamID and API key in Settings.")
      }
    } catch (err) {
      setOwnedError("Failed to load your Steam library. Please try again later.")
    } finally {
      setLoadingOwned(false)
    }
  }

  function formatPlaytime(minutes: number): string {
    if (!minutes || minutes <= 0) return "Unplayed"
    if (minutes < 60) return `${minutes} min`
    return `${Math.round(minutes / 60)} hrs`
  }

  function formatSize(bytes: number): string {
    if (bytes === 0) return "Unknown"
    const kb = bytes / 1024
    if (kb < 1024) return `${kb.toFixed(0)} KB`
    const mb = kb / 1024
    if (mb < 1024) return `${mb.toFixed(0)} MB`
    const gb = mb / 1024
    return `${gb.toFixed(1)} GB`
  }

  const downloadableAppIds = discovered.map((g) => g.appid)

  const downloadGameNames = Object.fromEntries([
    ...discovered.map((g) => [g.appid, g.name] as const),
    ...(ownedGames ?? []).map((g) => [g.appid, g.name] as const),
  ])

  const filteredOwnedGames = (ownedGames ?? []).filter((game) =>
    game.name.toLowerCase().includes(ownedFilter.trim().toLowerCase()),
  )

  return (
    <div data-controller-scope='discover'>
      <ControllerNavigationBoundary
        backHref="/browse"
        scopeSelector="[data-controller-scope='discover']"
      />
      <main className='container mx-auto px-4 py-14 md:px-6 md:py-16'>
        <div className='flex items-center justify-between mb-6'>
          <h2 className='text-3xl font-bold'>Discover Steam Games</h2>
          <Button
            onClick={handleScan}
            disabled={scanning || loading}
            variant='outline'
          >
            <RefreshCw className={`h-4 w-4 mr-2 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? 'Scanning...' : 'Scan Library'}
          </Button>
        </div>

        <p className='text-muted-foreground mb-8'>
          Scan your Steam library to discover games. Claim them to add to your catalog, then download for streaming.
        </p>

        <section className='mb-6 rounded-lg border border-border bg-card p-6'>
          <div className='mb-4 flex items-center gap-2'>
            <CloudDownload className='h-5 w-5 text-primary' />
            <h3 className='text-lg font-semibold'>Download by AppID</h3>
          </div>
          <div className='flex flex-col gap-3 sm:flex-row sm:items-end'>
            <div className='flex-1'>
              <label htmlFor='discover-appid' className='mb-1.5 block text-sm font-medium'>
                Steam AppID
              </label>
              <Input
                id='discover-appid'
                inputMode='numeric'
                placeholder='427520'
                value={appIdInput}
                onChange={(event) => setAppIdInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void handleDownloadByAppId()
                }}
              />
            </div>
            <div className='flex-1'>
              <label htmlFor='discover-guard-code' className='mb-1.5 block text-sm font-medium'>
                Steam Guard Code <span className='font-normal text-muted-foreground'>(optional)</span>
              </label>
              <Input
                id='discover-guard-code'
                autoComplete='one-time-code'
                placeholder='2FA code'
                value={guardCode}
                onChange={(event) => setGuardCode(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void handleDownloadByAppId()
                }}
              />
            </div>
            <Button onClick={handleDownloadByAppId} disabled={downloading}>
              <Download className='h-4 w-4 mr-2' />
              Download
            </Button>
          </div>
          <p className='mt-3 text-xs text-muted-foreground'>
            {steam?.username ? (
              <span className='inline-flex items-center gap-1.5'>
                <ShieldCheck className='h-3.5 w-3.5 text-emerald-400' />
                Using Steam account: <span className='font-medium text-foreground'>{steam.username}</span>
              </span>
            ) : (
              <>
                No Steam account saved — anonymous/free-to-play only.{" "}
                <Link
                  href='/settings?tab=steam'
                  className='underline underline-offset-2 hover:text-foreground'
                >
                  Add credentials in Settings →
                </Link>
              </>
            )}
          </p>
        </section>

        <section className='mb-8 rounded-lg border border-border bg-card p-6'>
          <div className='mb-4 flex items-center gap-2'>
            <Library className='h-5 w-5 text-primary' />
            <h3 className='text-lg font-semibold'>My Steam Library</h3>
          </div>

          {steamApiReady ? (
            ownedGames === null ? (
              <div className='flex flex-col items-start gap-3'>
                <p className='text-sm text-muted-foreground'>
                  Load the games owned by your Steam account to install them directly.
                </p>
                <Button onClick={handleLoadOwned} disabled={loadingOwned} variant='outline'>
                  {loadingOwned ? (
                    <RefreshCw className='h-4 w-4 mr-2 animate-spin' />
                  ) : (
                    <Library className='h-4 w-4 mr-2' />
                  )}
                  {loadingOwned ? "Loading…" : "Load Owned Games"}
                </Button>
                {ownedError && <p className='text-sm text-red-400'>{ownedError}</p>}
              </div>
            ) : (
              <div className='flex flex-col gap-4'>
                <Input
                  aria-label='Filter owned games'
                  placeholder='Search your library…'
                  value={ownedFilter}
                  onChange={(event) => setOwnedFilter(event.target.value)}
                  className='sm:max-w-sm'
                />
                {filteredOwnedGames.length === 0 ? (
                  <p className='py-6 text-center text-sm text-muted-foreground'>
                    No owned games match your search.
                  </p>
                ) : (
                  <div className='grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6'>
                    {filteredOwnedGames.map((game) => {
                      const installed = installedAppIds.includes(game.appid)
                      return (
                        <div
                          key={game.appid}
                          className='overflow-hidden rounded-lg border border-border bg-card'
                        >
                          <div className='relative aspect-video w-full bg-muted'>
                            <GameCover
                              title={game.name}
                              src={game.headerUrl || null}
                              className='h-full w-full'
                              imgClassName='h-full w-full object-cover'
                            />
                            {installed && (
                              <span className='absolute right-2 top-2 rounded-full border border-emerald-400/30 bg-emerald-500/90 px-2 py-0.5 text-[11px] font-semibold text-white'>
                                Installed
                              </span>
                            )}
                          </div>
                          <div className='flex flex-col gap-2 p-3'>
                            <div>
                              <p className='line-clamp-1 text-sm font-medium' title={game.name}>
                                {game.name}
                              </p>
                              <p className='text-xs text-muted-foreground'>
                                {formatPlaytime(game.playtimeMinutes)}
                              </p>
                            </div>
                            {!installed && (
                              <Button
                                onClick={() => void handleDownload([game.appid], guardCode.trim() || undefined)}
                                disabled={downloading}
                                variant='outline'
                                size='sm'
                                className='w-full'
                              >
                                <Download className='h-3.5 w-3.5 mr-1.5' />
                                Download
                              </Button>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          ) : (
            <div className='flex flex-col items-start gap-3 rounded-xl border border-dashed border-border/70 bg-muted/20 px-5 py-6'>
              <p className='text-sm text-muted-foreground'>
                Connect your Steam Web API key to browse and install the games you own.
              </p>
              <Button variant='outline' size='sm' asChild>
                <Link href='/settings?tab=steam'>
                  <ExternalLink className='h-3.5 w-3.5 mr-1.5' />
                  Connect Steam API in Settings →
                </Link>
              </Button>
            </div>
          )}
        </section>

        {downloadAppIds.length > 0 && (
          <div className='mb-8'>
            <DownloadProgress
              games={downloadGameNames}
              onClear={() => setDownloadAppIds([])}
            />
          </div>
        )}

        {loading ? (
          <div className='flex items-center justify-center py-20'>
            <RefreshCw className='h-8 w-8 animate-spin text-muted-foreground' />
          </div>
        ) : discovered.length === 0 && existing.length === 0 ? (
          <div className='text-center py-20'>
            <Plus className='h-12 w-12 mx-auto text-muted-foreground mb-4' />
            <h3 className='text-xl font-semibold mb-2'>No games found</h3>
            <p className='text-muted-foreground mb-6'>
              {scanning
                ? 'Scanning your Steam library...'
                : 'Click "Scan Library" to discover your Steam games.'}
            </p>
          </div>
        ) : (
          <>
            {discovered.length > 0 && (
              <section className='mb-12'>
                <div className='flex items-center justify-between mb-4'>
                  <h3 className='text-xl font-semibold'>
                    New Games ({discovered.length})
                  </h3>
                  <Button
                    onClick={() => handleDownload(downloadableAppIds)}
                    disabled={downloading || downloadableAppIds.length === 0}
                    variant='outline'
                    size='sm'
                  >
                    <CloudDownload className='h-4 w-4 mr-2' />
                    Download All
                  </Button>
                </div>
                <div className='grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4'>
                  {discovered.map((game) => (
                    <div
                      key={game.appid}
                      className='rounded-lg border border-border bg-card overflow-hidden'
                    >
                      <div className='aspect-video w-full bg-muted flex items-center justify-center'>
                        <span className='text-muted-foreground text-sm'>AppID {game.appid}</span>
                      </div>
                      <CardContent className='p-4'>
                        <CardTitle className='mb-1 line-clamp-1'>{game.name}</CardTitle>
                        <CardDescription className='mb-3 line-clamp-2'>
                          {formatSize(game.sizeOnDisk)}
                        </CardDescription>
                        <div className='flex gap-2'>
                          <Button
                            onClick={() => handleClaim(game.appid.toString())}
                            className='flex-1'
                            size='sm'
                          >
                            <Plus className='h-4 w-4 mr-1' />
                            Claim
                          </Button>
                          <Button
                            onClick={() => handleDownload([game.appid])}
                            disabled={downloading}
                            variant='outline'
                            size='sm'
                          >
                            <Download className='h-4 w-4' />
                          </Button>
                        </div>
                      </CardContent>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {existing.length > 0 && (
              <section>
                <h3 className='text-xl font-semibold mb-4'>
                  Already in Catalog ({existing.length})
                </h3>
                <div className='grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4'>
                  {existing.map((game) => (
                    <HoverCard
                      key={game.GameID}
                      href={`/browse/${game.GameID}`}
                      className='h-full cursor-pointer gap-0 overflow-hidden rounded-lg py-0'
                      data-controller-focus=''
                    >
                      <div className='relative aspect-video w-full overflow-hidden rounded-t-lg bg-muted'>
                        {game.s3?.[0] ? (
                          <img
                            src={game.s3[0]}
                            alt={game.title}
                            className='h-full w-full object-cover transition-transform duration-500 group-hover:scale-105'
                          />
                        ) : (
                          <div className='flex h-full w-full items-center justify-center text-muted-foreground'>
                            No image
                          </div>
                        )}
                      </div>
                      <CardContent className='flex grow flex-col px-4 py-3'>
                        <CardTitle className='mb-1 line-clamp-1 text-lg font-semibold transition-colors group-hover:text-primary'>
                          {game.title}
                        </CardTitle>
                        <CardDescription className='line-clamp-2'>
                          {game.sDescript}
                        </CardDescription>
                      </CardContent>
                    </HoverCard>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  )
}
