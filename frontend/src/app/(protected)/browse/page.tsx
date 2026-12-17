import type { Metadata } from "next"

import { ControllerNavigationBoundary } from "@/components/controller-navigation-boundary"

import { getGames } from "@/lib/actions/games"
import { isStaticExport } from "@/lib/static-export"

import LibraryClient from "./LibraryClient"

export const metadata: Metadata = {
  title: "Library",
}

export default async function Browse() {
  if (isStaticExport) {
    return null
  }

  const games = (await getGames()) ?? []

  return (
    <div data-controller-scope='browse'>
      <ControllerNavigationBoundary
        backHref={null}
        scopeSelector="[data-controller-scope='browse']"
      />
      <LibraryClient initialGames={games} />
    </div>
  )
}