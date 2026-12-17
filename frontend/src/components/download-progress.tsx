"use client"

import { useEffect, useState, useCallback, useRef } from "react"
import { X, CheckCircle2, AlertCircle, Loader2, ShieldAlert, Terminal, ChevronDown, ChevronUp } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { getDownloadStatus } from "@/lib/actions/games"
import { isStaticExport } from "@/lib/static-export"

type DownloadStatusType = {
  downloading: boolean
  appids: number[]
  completed: number[]
  failed: number[]
  progress: number
  stage?: string
  waitingForGuard?: boolean
  currentAppId?: number
  logs?: string[]
  error?: string
}

type DownloadProgressProps = {
  games: Record<number, string>
  onClear?: () => void
}

export function DownloadProgress({ games, onClear }: DownloadProgressProps) {
  const [status, setStatus] = useState<DownloadStatusType | null>(null)
  const [showLogs, setShowLogs] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const logEndRef = useRef<HTMLPreElement>(null)

  const fetchStatus = useCallback(async () => {
    try {
      const data = await getDownloadStatus()
      if (data) {
        setStatus((prev) => {
          // If a new download starts, un-dismiss automatically
          if (data.downloading && !prev?.downloading) {
            setDismissed(false)
          }
          return data
        })
      }
    } catch {
      // Silently fail - will retry
    }
  }, [])

  useEffect(() => {
    if (isStaticExport) return
    void fetchStatus()
    const interval = setInterval(() => void fetchStatus(), status?.downloading ? 2000 : 5000)
    return () => clearInterval(interval)
  }, [fetchStatus, status?.downloading])

  useEffect(() => {
    if (showLogs && logEndRef.current) {
      logEndRef.current.scrollTop = logEndRef.current.scrollHeight
    }
  }, [showLogs, status?.logs])

  if (dismissed || !status || status.appids.length === 0) return null

  const total = status.appids.length
  const completedCount = status.completed.length
  const failedCount = status.failed.length
  const isComplete = !status.downloading && total > 0
  const hasErrors = failedCount > 0 || Boolean(status.error)

  function getGameName(appid: number): string {
    return games[appid] || `AppID ${appid}`
  }

  function getStatusIcon(appid: number) {
    if (!status) return null
    if (status.completed.includes(appid)) {
      return <CheckCircle2 className="h-4 w-4 text-green-500" />
    }
    if (status.failed.includes(appid)) {
      return <AlertCircle className="h-4 w-4 text-red-500" />
    }
    if (status.downloading) {
      return <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
    }
    return null
  }

  return (
    <Card className="border-border/50 bg-card/60 backdrop-blur">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <CardTitle className="text-lg">Game Downloads</CardTitle>
              {status.downloading && (
                <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/15 px-2.5 py-0.5 text-xs font-medium text-blue-400">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  {status.progress}%
                </span>
              )}
              {isComplete && !hasErrors && (
                <span className="inline-flex items-center gap-1 rounded-full bg-green-500/15 px-2.5 py-0.5 text-xs font-medium text-green-400">
                  Done
                </span>
              )}
              {isComplete && hasErrors && (
                <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2.5 py-0.5 text-xs font-medium text-red-400">
                  Error
                </span>
              )}
            </div>
            <CardDescription className="mt-0.5">
              {status.stage ||
                (status.downloading
                  ? `Downloading ${completedCount} of ${total} games...`
                  : isComplete
                    ? hasErrors
                      ? `${completedCount} downloaded, ${failedCount} failed`
                      : `${completedCount} games downloaded`
                    : "Preparing downloads...")}
            </CardDescription>
          </div>
          <div className="flex items-center gap-1">
            {status.logs && status.logs.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowLogs((v) => !v)}
                className="h-7 gap-1 px-2 text-xs"
              >
                <Terminal className="h-3.5 w-3.5" />
                Logs
                {showLogs ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => {
                setDismissed(true)
                onClear?.()
              }}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <Progress value={status.progress} className="h-2" />

        {status.waitingForGuard && (
          <div className="flex items-center gap-2.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-300">
            <ShieldAlert className="h-4 w-4 shrink-0 animate-pulse" />
            <span>
              <strong>Steam Guard approval required:</strong> Open the Steam Mobile App on your phone and approve the sign-in request.
            </span>
          </div>
        )}

        {hasErrors && status.error && (
          <div className="flex items-start gap-2 rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-400">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{status.error}</span>
          </div>
        )}

        <div className="space-y-1.5">
          {status.appids.map((appid) => (
            <div
              key={appid}
              className="flex items-center justify-between text-sm rounded-md px-3 py-2 bg-muted/30"
            >
              <span className="flex items-center gap-2">
                {getStatusIcon(appid)}
                <span>{getGameName(appid)}</span>
              </span>
              <span className="text-xs text-muted-foreground font-mono">
                {status.completed.includes(appid)
                  ? "Installed"
                  : status.failed.includes(appid)
                    ? "Failed"
                    : status.downloading && status.currentAppId === appid
                      ? `${status.progress}%`
                      : status.downloading
                        ? "Queued"
                        : "—"}
              </span>
            </div>
          ))}
        </div>

        {showLogs && status.logs && status.logs.length > 0 && (
          <pre
            ref={logEndRef}
            className="max-h-56 overflow-y-auto rounded-md border border-border/60 bg-black/70 p-3 font-mono text-[11px] leading-relaxed text-zinc-300 whitespace-pre-wrap break-all"
          >
            {status.logs.join("\n")}
          </pre>
        )}
      </CardContent>
    </Card>
  )
}
