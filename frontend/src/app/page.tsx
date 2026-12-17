import Link from "next/link"

import RootRedirect from "@/components/RootRedirect"
import { isStaticExport } from "@/lib/static-export"

export default function Home() {
  if (isStaticExport) {
    return (
      <main className='flex min-h-screen flex-col items-center justify-center gap-6'>
        <span className='text-3xl font-bold tracking-tight'>QStratus</span>
        <Link href='/signin' className='text-sm text-muted-foreground hover:text-foreground'>
          Sign in
        </Link>
      </main>
    )
  }

  return <RootRedirect />
}