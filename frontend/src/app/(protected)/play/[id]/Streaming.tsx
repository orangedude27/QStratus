import { Dispatch, SetStateAction, useEffect, useMemo, useRef, useState } from "react"

import { ChevronDown, Eye, MousePointer2, Volume2, VolumeX } from "lucide-react"

import { useAuth } from "@/components/auth/AuthProvider"

import { useStreamRouter } from "@/lib/transport/hooks/streamRouter"
import { useControlStream } from "@/lib/transport/hooks/controlStream"
import { useVideoStream } from "@/lib/transport/hooks/videoStream"
import { useAudioStream } from "@/lib/transport/hooks/audioStream"
import { useInputStream } from "@/lib/transport/hooks/inputStream"
import { useKbmInput } from "@/lib/transport/hooks/kbmInput"

import {
  DEFAULT_USER_PREFERENCES,
  normalizeUserPreferences,
  readCachedUserPreferences,
} from "@/lib/types"

import { StatusType } from "@/lib/transport/types"

type Props = {
  handleConnecting: (
    url: string,
    tlsFingerprint: string,
  ) => Promise<WebTransport | undefined>
  webtransportIP: string | null
  tlsFingerprint: string | null
  status: Exclude<StatusType, "NOT_STARTED" | "ERROR">
  setStatus: Dispatch<SetStateAction<StatusType>>
  setErrorMessage: (message: string | null) => Promise<void> | void
}

export default function Streaming({
  handleConnecting,
  webtransportIP,
  tlsFingerprint,
  status,
  setStatus,
  setErrorMessage,
}: Readonly<Props>) {
  const { user } = useAuth()

  const prefs = useMemo(
    () =>
      normalizeUserPreferences(
        user?.Preferences ?? readCachedUserPreferences() ?? DEFAULT_USER_PREFERENCES,
      ),
    // Preferences are read once when the stream surface mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const hasStartedRef = useRef(false)
  const isMountedRef = useRef(true)
  const [pointerLockEnabled, setPointerLockEnabled] = useState(false)
  const [hudCollapsed, setHudCollapsed] = useState(!prefs.showHud)
  const hasAppliedPointerLockDefaultRef = useRef(false)

  const { handleStream } = useStreamRouter()

  const { handleControlStream } = useControlStream()
  const { handleVideoStreams } = useVideoStream(canvasRef, setStatus)
  const { handleAudioStreams, isMuted, toggleMute } = useAudioStream(
    undefined,
    prefs.muteAudio,
  )
  const { handleInputStream, sendInputPacket } = useInputStream()

  const isStreaming = status === "STREAMING"

  useKbmInput({
    sendPacket: sendInputPacket,
    targetRef: canvasRef,
    enabled: isStreaming,
    pointerLock: pointerLockEnabled,
  })

  useEffect(() => {
    const handlePointerLockChange = () => {
      setPointerLockEnabled(document.pointerLockElement === canvasRef.current)
    }

    document.addEventListener("pointerlockchange", handlePointerLockChange)
    return () => {
      document.removeEventListener("pointerlockchange", handlePointerLockChange)
    }
  }, [])

  const togglePointerLock = () => {
    const canvas = canvasRef.current
    if (!canvas) {
      return
    }

    if (document.pointerLockElement === canvas) {
      document.exitPointerLock()
    } else {
      void canvas.requestPointerLock()
    }
  }

  // Apply the account's "default to pointer lock" preference once streaming
  // starts. Browsers may reject the request without a user gesture; it is
  // best-effort and the HUD button remains as a fallback.
  useEffect(() => {
    if (!isStreaming || !prefs.pointerLockDefault) {
      return
    }

    if (hasAppliedPointerLockDefaultRef.current) {
      return
    }

    hasAppliedPointerLockDefaultRef.current = true

    const canvas = canvasRef.current
    if (canvas && document.pointerLockElement !== canvas) {
      void canvas.requestPointerLock().catch(() => {
        // Best-effort; browsers may require a user gesture.
      })
    }
  }, [isStreaming, prefs.pointerLockDefault])

  // Ctrl+Shift+H toggles the in-stream HUD.
  useEffect(() => {
    if (!isStreaming) {
      return
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.shiftKey && event.code === "KeyH") {
        event.preventDefault()
        setHudCollapsed((previous) => !previous)
      }
    }

    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [isStreaming])

  useEffect(() => {
    isMountedRef.current = true

    if (status !== "LOADING") {
      return
    }

    if (!webtransportIP || !tlsFingerprint) {
      return
    }

    if (hasStartedRef.current) {
      return
    }
    hasStartedRef.current = true

    const handleMount = async () => {
      const port = process.env.NEXT_PUBLIC_STRATUSD_PORT || "443"
      const url = `${webtransportIP}:${port}`

      const transport = await handleConnecting(url, tlsFingerprint)

      if (!transport || !isMountedRef.current) {
        return
      }

      if (!isMountedRef.current) {
        return
      }

      await handleStream(transport, {
        handleControlStream,
        handleVideoStreams,
        handleAudioStreams,
        handleInputStream,
      })

      if (!isMountedRef.current) {
        return
      }

      await setErrorMessage("Connection closed.")

      setStatus((previousStatus) =>
        previousStatus === "LOADING" ? "STREAMING" : previousStatus,
      )
    }

    void handleMount()

    return () => {
      isMountedRef.current = false
    }
  }, [
    handleConnecting,
    handleControlStream,
    handleStream,
    handleAudioStreams,
    handleInputStream,
    handleVideoStreams,
    setErrorMessage,
    tlsFingerprint,
    webtransportIP,
  ])

  return (
    <>
      {status === "LOADING" && <Loading />}
      <canvas
        className={
          `h-full w-full ` + (status === "STREAMING" ? "block" : "hidden")
        }
        ref={canvasRef}
      />
      {isStreaming &&
        (hudCollapsed ? (
          <button
            type='button'
            onClick={() => setHudCollapsed(false)}
            aria-label='Show stream HUD (Ctrl+Shift+H)'
            title='Show HUD (Ctrl+Shift+H)'
            className='fixed bottom-3 right-3 z-20 flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-black/40 text-white/60 backdrop-blur transition-colors hover:bg-black/70 hover:text-white/90'
          >
            <Eye className='h-4 w-4' />
          </button>
        ) : (
          <div className='fixed bottom-3 right-3 z-20 flex items-center gap-1 rounded-full border border-white/10 bg-black/45 py-1 pl-3 pr-1 text-white/80 shadow-lg backdrop-blur'>
            <span className='relative mr-1.5 flex h-2 w-2'>
              <span className='absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/60 motion-reduce:animate-none' />
              <span className='relative inline-flex h-2 w-2 rounded-full bg-emerald-400' />
            </span>
            <span className='font-mono text-xs font-medium tracking-wide text-white/70'>
              Live
            </span>

            <span className='mx-1.5 h-4 w-px bg-white/15' />

            <button
              type='button'
              onClick={toggleMute}
              aria-label={isMuted ? "Unmute audio" : "Mute audio"}
              title={isMuted ? "Unmute audio" : "Mute audio"}
              className='flex h-7 w-7 items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white'
            >
              {isMuted ? (
                <VolumeX className='h-4 w-4' />
              ) : (
                <Volume2 className='h-4 w-4' />
              )}
            </button>

            <button
              type='button'
              onClick={togglePointerLock}
              aria-pressed={pointerLockEnabled}
              aria-label='Toggle pointer lock'
              title='Toggle pointer lock (relative mouse mode). Cursor/absolute mode is recommended for games like Factorio.'
              className={
                "flex h-7 items-center gap-1 rounded-full px-2 font-mono text-xs transition-colors hover:bg-white/10 " +
                (pointerLockEnabled ? "text-emerald-300" : "text-white/70 hover:text-white")
              }
            >
              <MousePointer2 className='h-3.5 w-3.5' />
              {pointerLockEnabled ? "On" : "Off"}
            </button>

            <span className='mx-1.5 hidden h-4 w-px bg-white/15 md:block' />
            <span className='hidden font-mono text-[11px] text-white/45 md:inline'>
              Hold Esc to exit
            </span>

            <button
              type='button'
              onClick={() => setHudCollapsed(true)}
              aria-label='Hide stream HUD (Ctrl+Shift+H)'
              title='Hide HUD (Ctrl+Shift+H)'
              className='ml-1 flex h-7 w-7 items-center justify-center rounded-full text-white/50 transition-colors hover:bg-white/10 hover:text-white/90'
            >
              <ChevronDown className='h-4 w-4' />
            </button>
          </div>
        ))}
    </>
  )
}

export function LoadingScreen() {
  return (
    <div className='relative flex h-full w-full items-center justify-center overflow-hidden bg-black'>
      <video
        className='absolute inset-0 h-full w-full object-cover opacity-60'
        autoPlay
        muted
        loop
        playsInline
      >
        <source src='/loading.mp4' type='video/mp4' />
      </video>
    </div>
  )
}

function Loading() {
  return <LoadingScreen />
}
