"use client"

import { useRouter } from "next/navigation"
import { useEffect } from "react"

import { useAuth } from "@/components/auth/AuthProvider"

export default function RootRedirect() {
  const { status, token } = useAuth()
  const router = useRouter()

  useEffect(() => {
    if (status === "loading") {
      return
    }

    if (status === "authenticated" && token) {
      router.replace("/browse")
      return
    }

    router.replace("/signin")
  }, [status, token, router])

  return (
    <main className='flex min-h-screen flex-col items-center justify-center gap-6 bg-background'>
      <div className='flex items-center gap-3'>
        <span className='relative flex h-3 w-3'>
          <span className='absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/60 motion-reduce:animate-none' />
          <span className='relative inline-flex h-3 w-3 rounded-full bg-emerald-400' />
        </span>
        <span className='text-3xl font-bold tracking-tight text-foreground'>
          QStratus
        </span>
      </div>

      <div
        className='h-6 w-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-foreground/80 motion-reduce:animate-none'
        role='status'
        aria-label='Loading QStratus'
      />
    </main>
  )
}