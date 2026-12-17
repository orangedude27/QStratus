"use client"

import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import { Gamepad2, Plus, Search } from "lucide-react"

import GameCover, { coverStyle } from "@/components/GameCover"
import { Button } from "@/components/ui/button"
import { getNodes, type NodeHeartbeat } from "@/lib/actions/dashboard"
import type { GameType } from "@/lib/types"

type Props = {
  initialGames: GameType[]
}

type FilterTab = "installed" | "all"

export default function LibraryClient({ initialGames }: Readonly<Props>) {
  const games = initialGames ?? []
  const [nodes, setNodes] = useState<NodeHeartbeat[] | null>(null)
  const [tab, setTab] = useState<FilterTab>("installed")

  useEffect(() => {
    let cancelled = false

    getNodes().then((data) => {
      if (!cancelled) {
        setNodes(data ?? [])
      }
    })

    return () => {
      cancelled = true
    }
  }, [])

  const installedGameIds = useMemo(() => {
    const ids = new Set<string>()

    for (const node of nodes ?? []) {
      for (const id of node.payload?.games ?? []) {
        ids.add(id.toLowerCase())
      }
    }

    return ids
  }, [nodes])

  const isInstalled = (game: GameType) =>
    installedGameIds.has(game.GameID.toLowerCase()) ||
    Boolean(game.appid && installedGameIds.has(`steam-${game.appid}`))

  const onlineNodes = nodes ?? []
  const primaryNode = onlineNodes[0] ?? null

  const heroGame = useMemo(() => {
    if (games.length === 0) {
      return null
    }

    return games.find(isInstalled) ?? games[0]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [games, installedGameIds])

  const visibleGames =
    tab === "installed" ? games.filter(isInstalled) : games

  const totalSessions = onlineNodes.reduce(
    (sum, node) => sum + (node.payload?.sessions?.length ?? 0),
    0,
  )

  return (
    <div className='container mx-auto w-full max-w-7xl px-4 py-6 md:px-6'>
      {heroGame && (
        <HeroSpotlight
          game={heroGame}
          installed={isInstalled(heroGame)}
        />
      )}

      {primaryNode && (
        <ServerStrip node={primaryNode} sessionCount={totalSessions} />
      )}

      <div className='mt-8 mb-5 flex flex-wrap items-center justify-between gap-3'>
        <div
          role='tablist'
          aria-label='Library filter'
          className='inline-flex items-center gap-1 rounded-full border border-border/70 bg-muted/30 p-1'
        >
          <FilterTabButton
            active={tab === "installed"}
            onClick={() => setTab("installed")}
          >
            Installed
          </FilterTabButton>
          <FilterTabButton
            active={tab === "all"}
            onClick={() => setTab("all")}
          >
            All Games
          </FilterTabButton>
        </div>

        <div className='flex items-center gap-2'>
          <Button variant='outline' size='sm' asChild>
            <Link href='/browse/discover'>
              <Search className='mr-1.5 h-3.5 w-3.5' />
              Steam / Discover
            </Link>
          </Button>
          <Button variant='outline' size='sm' asChild>
            <Link href='/browse/manage'>
              <Plus className='mr-1.5 h-3.5 w-3.5' />
              Add Game
            </Link>
          </Button>
        </div>
      </div>

      {visibleGames.length === 0 ? (
        <EmptyLibrary tab={tab} onShowAll={() => setTab("all")} />
      ) : (
        <section className='grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4'>
          {visibleGames.map((game) => (
            <GameCard
              key={game.GameID}
              game={game}
              installed={isInstalled(game)}
            />
          ))}
        </section>
      )}
    </div>
  )
}

function FilterTabButton({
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
        "rounded-full px-4 py-1.5 text-sm font-medium transition-colors " +
        (active
          ? "bg-background text-foreground shadow-sm"
          : "text-muted-foreground hover:text-foreground")
      }
    >
      {children}
    </button>
  )
}

function HeroSpotlight({
  game,
  installed,
}: Readonly<{
  game: GameType
  installed: boolean
}>) {
  const description = game.sDescript
  const genres = game.genres?.slice(0, 4) ?? []

  return (
    <section className='group relative isolate block overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 shadow-2xl shadow-black/30'>
      <GameCover
        title={game.title}
        src={game.s3?.[0]}
        className='absolute inset-0 h-full w-full transition duration-700 group-hover:scale-105'
        imgClassName='absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-105'
      />

      <div className='absolute inset-0 bg-linear-to-r from-black via-black/80 to-black/30' />
      <div className='absolute inset-0 bg-linear-to-t from-black/90 via-transparent to-black/20' />

      <div className='relative flex min-h-96 flex-col justify-end gap-4 px-6 py-8 text-white md:min-h-112 md:px-10 md:py-10'>
        <div>
          {installed ? (
            <span className='inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300 backdrop-blur-sm'>
              <span className='h-1.5 w-1.5 rounded-full bg-emerald-400' />
              Ready to Play
            </span>
          ) : (
            <span className='inline-flex items-center rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-white/70 backdrop-blur-sm'>
              Not Installed
            </span>
          )}
        </div>

        <div className='max-w-2xl'>
          <h1 className='text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl'>
            {game.title}
          </h1>
          <p className='mt-2 text-sm uppercase tracking-[0.2em] text-white/60'>
            {game.developer}
          </p>

          <div className='mt-4 flex flex-wrap gap-2'>
            {genres.map((genre) => (
              <span
                key={genre}
                className='rounded-full border border-white/15 bg-black/25 px-3 py-1 text-xs font-medium text-white/80 uppercase backdrop-blur-sm'
              >
                {genre}
              </span>
            ))}
          </div>

          <p className='mt-4 max-w-2xl text-sm leading-7 text-white/80 line-clamp-3 md:text-base'>
            {description}
          </p>
        </div>

        <div className='flex flex-wrap items-center gap-3'>
          <Button size='lg' asChild>
            <Link href={`/play/${game.GameID}`}>
              <Gamepad2 className='mr-2 h-4 w-4' />
              Play Now
            </Link>
          </Button>
          <Button
            size='lg'
            variant='secondary'
            asChild
            className='bg-white/10 text-white backdrop-blur-sm hover:bg-white/20'
          >
            <Link href={`/browse/${game.GameID}`}>Details</Link>
          </Button>
        </div>
      </div>
    </section>
  )
}

function ServerStrip({
  node,
  sessionCount,
}: Readonly<{
  node: NodeHeartbeat
  sessionCount: number
}>) {
  return (
    <div className='mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-border/60 bg-card/40 px-4 py-2.5 text-xs text-muted-foreground'>
      <span className='inline-flex items-center gap-2 font-medium text-foreground'>
        <span className='relative flex h-2 w-2'>
          <span className='absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/60 motion-reduce:animate-none' />
          <span className='relative inline-flex h-2 w-2 rounded-full bg-emerald-400' />
        </span>
        {node.payload?.hostname || node.name}
        <span className='text-emerald-400'>Online</span>
      </span>

      {node.payload && (
        <>
          <span>
            CPU {node.payload.cpu_load.toFixed(2)} /{" "}
            {node.payload.cpu_count} cores
          </span>
          <span>
            RAM {formatGb(node.payload.ram_used)} / {formatGb(node.payload.ram_total)}{" "}
            GB
          </span>
          <span>{node.payload.temperature.toFixed(0)}°C</span>
          <span>
            {sessionCount} active {sessionCount === 1 ? "session" : "sessions"}
          </span>
        </>
      )}

      <Link
        href='/dashboard'
        className='ml-auto font-medium text-muted-foreground transition-colors hover:text-foreground'
      >
        Dashboard →
      </Link>
    </div>
  )
}

function EmptyLibrary({
  tab,
  onShowAll,
}: Readonly<{
  tab: FilterTab
  onShowAll: () => void
}>) {
  return (
    <div className='flex flex-col items-center gap-5 rounded-2xl border border-dashed border-border/70 bg-card/30 px-6 py-16 text-center'>
      <div
        className='flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10'
        style={coverStyle("empty library")}
      >
        <Gamepad2 className='h-6 w-6 text-white/40' />
      </div>

      <div>
        <h2 className='text-lg font-semibold text-foreground'>
          {tab === "installed"
            ? "No installed games on your server"
            : "No games in your catalog yet"}
        </h2>
        <p className='mt-1 max-w-md text-sm text-muted-foreground'>
          {tab === "installed"
            ? "Nothing on your streaming server matches the catalog yet. Install a game on your server, or add one to the catalog."
            : "Add a game to your catalog or discover Steam games to get started."}
        </p>
      </div>

      <div className='flex flex-wrap items-center justify-center gap-2'>
        <Button variant='outline' size='sm' onClick={onShowAll}>
          All Games
        </Button>
        <Button variant='outline' size='sm' asChild>
          <Link href='/browse/discover'>Discover Steam Games</Link>
        </Button>
        <Button variant='outline' size='sm' asChild>
          <Link href='/browse/manage'>Add Game</Link>
        </Button>
      </div>
    </div>
  )
}

function GameCard({
  game,
  installed,
}: Readonly<{
  game: GameType
  installed: boolean
}>) {
  return (
    <article className='group flex h-full flex-col overflow-hidden rounded-xl border border-border/70 bg-card/50 transition-colors hover:border-border hover:bg-card'>
      <div className='relative aspect-video w-full overflow-hidden bg-muted'>
        <GameCover
          title={game.title}
          src={game.s3?.[0]}
          imgClassName='h-full w-full object-cover transition-transform duration-500 group-hover:scale-105'
          className='h-full w-full'
        />

        <span
          className={
            "absolute left-2 top-2 rounded-full px-2.5 py-0.5 text-[11px] font-semibold backdrop-blur-sm " +
            (installed
              ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/30"
              : "bg-black/40 text-white/60 border border-white/10")
          }
        >
          {installed ? "Ready" : "Not installed"}
        </span>
      </div>

      <div className='flex grow flex-col px-4 py-3'>
        <h3 className='line-clamp-1 font-semibold text-foreground'>
          {game.title}
        </h3>
        <p className='mt-0.5 line-clamp-1 text-xs text-muted-foreground'>
          {[game.developer, ...(game.genres?.slice(0, 2) ?? [])]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p className='mt-2 line-clamp-2 grow text-sm text-muted-foreground'>
          {game.sDescript}
        </p>

        <div className='mt-4 flex items-center justify-between gap-2'>
          <Button
            size='sm'
            variant={installed ? "default" : "outline"}
            asChild
          >
            <Link href={`/play/${game.GameID}`}>Play</Link>
          </Button>
          <Link
            href={`/browse/${game.GameID}`}
            className='text-xs font-medium text-muted-foreground transition-colors hover:text-foreground'
          >
            Details
          </Link>
        </div>
      </div>
    </article>
  )
}

function formatGb(bytes: number): string {
  return (bytes / 10 ** 9).toFixed(1)
}