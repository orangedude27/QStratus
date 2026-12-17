"use client"

import { useState, type CSSProperties } from "react"

import { Gamepad2 } from "lucide-react"

// Deterministic dark radial gradients (amber / slate / indigo families) so
// missing cover art never renders an ugly grey "No image" box.
const PALETTES: Array<[string, string]> = [
  ["#1c1917", "#451a03"], // stone -> amber-950
  ["#0f172a", "#1e293b"], // slate-950 -> slate-800
  ["#1e1b4b", "#312e81"], // indigo-950 -> indigo-900
  ["#171717", "#292524"], // neutral-950 -> stone-800
  ["#1c1210", "#3b1d0c"], // warm brown -> deep amber
  ["#111827", "#1f2937"], // gray-950 -> gray-800
]

export function hashTitle(title: string): number {
  let hash = 0

  for (let i = 0; i < title.length; i++) {
    hash = (hash * 31 + title.charCodeAt(i)) | 0
  }

  return Math.abs(hash)
}

export function coverStyle(title: string): CSSProperties {
  const hash = hashTitle(title)
  const [base, glow] = PALETTES[hash % PALETTES.length]
  const x = 20 + (hash % 60)
  const y = 15 + ((hash >> 3) % 60)

  return {
    backgroundImage: `radial-gradient(circle at ${x}% ${y}%, ${glow} 0%, ${base} 65%)`,
  }
}

type Props = {
  title: string
  src?: string | null
  className?: string
  imgClassName?: string
}

export default function GameCover({ title, src, className, imgClassName }: Readonly<Props>) {
  const [failed, setFailed] = useState(false)

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={title}
        loading='lazy'
        onError={() => setFailed(true)}
        className={imgClassName ?? className}
      />
    )
  }

  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden ${className ?? ""}`}
      style={coverStyle(title)}
      role='img'
      aria-label={title}
    >
      <Gamepad2
        aria-hidden='true'
        className='h-1/4 w-1/4 text-white/10'
      />
      <span className='absolute inset-x-0 bottom-0 truncate px-3 pb-2 text-sm font-bold tracking-tight text-white/15 uppercase'>
        {title}
      </span>
    </div>
  )
}