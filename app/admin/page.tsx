import Link from 'next/link'
import type { Metadata } from 'next'
import { requireStaff } from '@/lib/auth/staff'

export const metadata: Metadata = { title: 'Admin' }

const TOOLS = [
  { href: '/admin/data-buyers', title: 'Data buyers', text: 'Partner organisations, their access rights and the export log.' },
  { href: '/admin/data-export', title: 'Export builder', text: 'Preview what each partner would receive for a consenting farmer.' },
  { href: '/field', title: 'Field team', text: 'Assignments, field reports and blind labelling of scans.' },
  { href: '/data', title: 'Data page', text: 'Public view of the partner API and the published soil data.' },
  { href: '/research', title: 'Research method', text: 'How the verdict and the heavy metal score are built.' },
]

export default async function AdminHome() {
  await requireStaff(['supervisor', 'admin'])
  return (
    <div className="container-x grid gap-6 py-10">
      <header className="grid gap-1">
        <p className="eyebrow">Admin</p>
        <h1 className="font-[family-name:var(--font-display)] text-[1.9rem] leading-tight">Admin tools</h1>
      </header>
      <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2">
        {TOOLS.map((t) => (
          <li key={t.href}>
            <Link href={t.href} className="card block h-full no-underline hover:border-[var(--line-strong)]">
              <p className="m-0 text-[16px] font-semibold text-[var(--ink)]">{t.title}</p>
              <p className="m-0 mt-1 text-sm text-[var(--ink-2)]">{t.text}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
