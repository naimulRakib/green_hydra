'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const BASE = [
  { href: '/field', label: 'Home' },
  { href: '/field/new', label: 'New report' },
  { href: '/field/verify', label: 'Label scans' },
]

export default function FieldNav({ canManage }: { canManage: boolean }) {
  const pathname = usePathname()
  const items = canManage ? [...BASE, { href: '/field/manage', label: 'Manage' }] : BASE

  return (
    <nav className="tab-nav" aria-label="Field team">
      {items.map((i) => {
        const active = i.href === '/field' ? pathname === '/field' : pathname.startsWith(i.href)
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? 'page' : undefined}
            className={`tab-item${active ? ' active' : ''}`}
            style={{ minHeight: 48, display: 'inline-flex', alignItems: 'center' }}
          >
            {i.label}
          </Link>
        )
      })}
    </nav>
  )
}
