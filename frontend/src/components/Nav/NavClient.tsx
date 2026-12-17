"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import Image from "next/image"
import { Menu, Settings } from "lucide-react"
import { useEffect, useState } from "react"

import Logo from "@/assets/stratus-logo.png"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useAuth } from "@/components/auth/AuthProvider"
import { getNodes } from "@/lib/actions/dashboard"
import { isStaticExport } from "@/lib/static-export"

import type { GameType } from "@/lib/types"

import SearchBar from "./SearchBar"

type Props = {
  games: GameType[]
  revealOnScroll?: boolean
  hideSearchBar?: boolean
}

const LAUNCHER_NAV_LINKS = [
  { href: "/browse", label: "Library" },
  { href: "/browse/discover", label: "Discover" },
  { href: "/browse/manage", label: "Manage" },
  { href: "/dashboard", label: "Server" },
]

const STATIC_EXPORT_NAV_LINKS = [
  { href: "/", label: "Home" },
  { href: "/#Blogs", label: "Blogs" },
  { href: "/direct-connect", label: "Direct Connect" },
]

export default function NavClient({
  games,
  revealOnScroll = false,
  hideSearchBar = false,
}: Readonly<Props>) {
  const [isRevealed, setIsRevealed] = useState(!revealOnScroll)
  const pathname = usePathname()
  const navLinks = isStaticExport ? STATIC_EXPORT_NAV_LINKS : LAUNCHER_NAV_LINKS

  const isActive = (href: string) => {
    if (href === "/browse") {
      if (pathname.startsWith("/browse/discover") || pathname.startsWith("/browse/manage")) {
        return false
      }

      return pathname === "/browse" || /^\/browse\/[^/]+$/.test(pathname)
    }

    return pathname === href || pathname.startsWith(`${href}/`)
  }

  useEffect(() => {
    if (!revealOnScroll) {
      setIsRevealed(true)
      return
    }

    const updateNavVisibility = () => {
      setIsRevealed(window.scrollY > 96)
    }

    updateNavVisibility()
    window.addEventListener("scroll", updateNavVisibility, { passive: true })

    return () => {
      window.removeEventListener("scroll", updateNavVisibility)
    }
  }, [revealOnScroll])

  return (
    <nav
      className={
        (revealOnScroll
          ? "fixed transition-all duration-300 ease-out "
          : "sticky ") +
        "top-0 left-0 right-0 z-40 border-b bg-background/95 backdrop-blur " +
        (isRevealed
          ? "translate-y-0 opacity-100"
          : "pointer-events-none -translate-y-full opacity-0")
      }
    >
      <div className='container flex h-16 items-center justify-between px-4 mx-auto gap-4'>
        <div className='flex items-center gap-6'>
          <Link href='/browse' className='flex items-center gap-2.5'>
            <Image
              src={Logo}
              alt='QStratus'
              unoptimized
              className='h-8 w-auto'
            />
            <span className='text-lg font-bold tracking-tight text-foreground'>
              QStratus
            </span>
          </Link>

          {!isStaticExport && (
            <div className='hidden items-center gap-6 md:flex'>
              {navLinks.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className={
                    "text-sm font-medium transition-colors hover:text-foreground " +
                    (isActive(link.href)
                      ? "text-foreground"
                      : "text-muted-foreground")
                  }
                >
                  {link.label}
                </Link>
              ))}
            </div>
          )}
        </div>

        {!hideSearchBar && !isStaticExport && (
          <div className='flex-1 max-w-xl mx-0 md:mx-4'>
            <SearchBar games={games} />
          </div>
        )}

        <div className='flex items-center gap-2'>
          {!isStaticExport && <ServerStatusPill />}
          {!isStaticExport && <AuthControls />}

          <div className='md:hidden'>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant='ghost' size='icon' aria-label='Menu'>
                  <Menu className='h-5 w-5' />
                </Button>
              </DropdownMenuTrigger>

              <DropdownMenuContent align='end'>
                {navLinks.map((link) => (
                  <DropdownMenuItem key={link.href} asChild>
                    <Link href={link.href} className='w-full cursor-pointer'>
                      {link.label}
                    </Link>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>
    </nav>
  )
}

function ServerStatusPill() {
  const { token } = useAuth()
  const router = useRouter()
  const [onlineCount, setOnlineCount] = useState<number | null>(null)
  const [hostname, setHostname] = useState<string | null>(null)

  useEffect(() => {
    if (!token) {
      setOnlineCount(null)
      return
    }

    let cancelled = false

    const poll = async () => {
      const nodes = await getNodes()
      if (cancelled) {
        return
      }

      const list = nodes ?? []
      setOnlineCount(list.length)
      setHostname(list[0]?.payload?.hostname ?? list[0]?.name ?? null)
    }

    void poll()
    const interval = setInterval(poll, 30_000)

    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [token])

  if (!token || onlineCount === null) {
    return null
  }

  const online = onlineCount > 0

  return (
    <button
      type='button'
      onClick={() => router.push("/dashboard")}
      aria-label={online ? "Server online" : "Server offline"}
      className='hidden items-center gap-2 rounded-full border border-border/70 bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground sm:inline-flex'
    >
      <span className='relative flex h-2 w-2'>
        {online && (
          <span className='absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/60 motion-reduce:animate-none' />
        )}
        <span
          className={
            "relative inline-flex h-2 w-2 rounded-full " +
            (online ? "bg-emerald-400" : "bg-amber-400/80")
          }
        />
      </span>
      <span>{online ? "Online" : "Offline"}</span>
      {online && hostname && (
        <span className='hidden max-w-36 truncate text-muted-foreground/70 md:inline'>
          · {hostname}
        </span>
      )}
    </button>
  )
}

function AuthControls() {
  const { user, logout } = useAuth()
  const router = useRouter()

  const handleLogout = async () => {
    await logout()
    router.push("/")
  }

  if (!user) {
    return (
      <Link href='/signin'>
        <Button>Log In</Button>
      </Link>
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button>{user.Username}</Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align='end'>
        <DropdownMenuItem asChild>
          <Link href='/settings' className='w-full cursor-pointer'>
            <Settings className='mr-2 h-4 w-4' />
            Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <button
            type='button'
            onClick={handleLogout}
            className='w-full cursor-pointer text-left'
          >
            Log Out
          </button>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}