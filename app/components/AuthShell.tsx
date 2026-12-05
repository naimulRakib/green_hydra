import Logo from './Logo'

/**
 * Two-panel sign-in layout. The left panel (desktop only) restates what the
 * product does in the three cause colours; the right panel holds the form.
 */
export default function AuthShell({
  title, titleBn, subtitle, children, footer,
}: {
  title: string
  titleBn: string
  subtitle: string
  children: React.ReactNode
  footer: React.ReactNode
}) {
  return (
    <div className="grid min-h-[calc(100vh-var(--header-h))] lg:grid-cols-[1fr_1.05fr]">
      <aside className="relative hidden overflow-hidden bg-[var(--brand)] p-12 text-white lg:grid lg:content-between">
        <svg className="pointer-events-none absolute inset-0 h-full w-full text-white opacity-[.07]" viewBox="0 0 600 800" preserveAspectRatio="xMidYMid slice" aria-hidden>
          <g fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <path d="M-20 560 C 140 500, 260 620, 420 560 S 560 500, 640 540" />
            <path d="M-20 620 C 140 560, 260 680, 420 620 S 560 560, 640 600" />
            <path d="M-20 680 C 140 620, 260 740, 420 680 S 560 620, 640 660" />
          </g>
        </svg>
        <div className="relative grid gap-6">
          <Logo size={40} />
          <h2 className="font-[family-name:var(--font-display)] text-[2.2rem] font-bold leading-[1.1] !text-white">
            Is it disease, chemical burn, or heavy metal?
          </h2>
          <p className="max-w-sm text-[16px] leading-relaxed text-white/80">
            Photograph a leaf. AgroSentinel adds the wind, the factories nearby and the soil evidence, then tells you what is most likely, and how to confirm it.
          </p>
        </div>
        <ul className="relative grid gap-3 text-[15px]">
          {([
            ['#7cc98a', 'Crop disease', 'spores, rings, spreading'],
            ['#f0a45a', 'Chemical burn', 'bleached tips, wind from a source'],
            ['#b3a8ee', 'Heavy metal', 'pale leaves, contaminated water'],
          ] as const).map(([c, name, hint]) => (
            <li key={name} className="flex items-baseline gap-3">
              <span className="h-2.5 w-2.5 shrink-0 translate-y-px rounded-full" style={{ background: c }} aria-hidden />
              <span><b className="font-semibold">{name}</b> <span className="text-white/65">· {hint}</span></span>
            </li>
          ))}
        </ul>
      </aside>

      <section className="grid place-items-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-[26rem]">
          <div className="mb-7 grid gap-1.5">
            <div className="mb-3 lg:hidden"><Logo size={36} /></div>
            <h1 className="font-[family-name:var(--font-display)] text-[1.9rem] font-bold leading-tight">{title}</h1>
            <p lang="bn" className="text-[15px] font-medium text-[var(--ink-3)]">{titleBn}</p>
            <p className="mt-1 text-[15px] text-[var(--ink-2)]">{subtitle}</p>
          </div>
          <div className="rounded-[14px] border border-[var(--line)] bg-white p-6 shadow-[var(--shadow-1)]">{children}</div>
          <p className="mt-5 text-center text-[15px] text-[var(--ink-2)]">{footer}</p>
        </div>
      </section>
    </div>
  )
}

export function Field({
  label, labelBn, name, type, placeholder, autoComplete, hint,
}: {
  label: string; labelBn: string; name: string; type: string
  placeholder?: string; autoComplete?: string; hint?: string
}) {
  return (
    <div>
      <label htmlFor={name} className="form-label">
        {label} <span lang="bn" className="font-normal text-[var(--ink-3)]">· {labelBn}</span>
      </label>
      <input id={name} name={name} type={type} required placeholder={placeholder} autoComplete={autoComplete} className="form-input" />
      {hint && <p className="mt-1.5 text-xs text-[var(--ink-3)]">{hint}</p>}
    </div>
  )
}

export function FormError({ message }: { message?: string }) {
  if (!message) return null
  return (
    <div role="alert" className="alert alert-danger mb-4 text-center">
      {message}
    </div>
  )
}
