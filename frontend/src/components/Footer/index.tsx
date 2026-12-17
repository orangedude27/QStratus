import Link from "next/link"

type Props = {
  logoLoading?: "eager" | "lazy"
}

const QUICK_LINKS = [
  { href: "/browse", label: "Library" },
  { href: "/browse/discover", label: "Discover" },
  { href: "/browse/manage", label: "Manage" },
  { href: "/dashboard", label: "Server" },
]

export default function Footer({ logoLoading: _logoLoading = "lazy" }: Readonly<Props>) {
  return (
    <footer className='w-full border-t bg-background'>
      <div className='container mx-auto flex flex-col items-center justify-between gap-2 px-4 py-4 text-xs text-muted-foreground sm:flex-row'>
        <p>
          <span className='font-semibold text-foreground/80'>QStratus</span>
          {" · Self-hosted game streaming"}
        </p>

        <nav aria-label='Quick links' className='flex items-center gap-4'>
          {QUICK_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className='font-medium transition-colors hover:text-foreground'
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  )
}