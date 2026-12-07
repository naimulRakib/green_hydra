export default function Loading() {
  return (
    <div className="mx-auto max-w-5xl p-4 grid gap-3 content-start" style={{ minHeight: '110vh' }} aria-busy="true" aria-live="polite">
      <p className="sr-only">Loading your dashboard · ড্যাশবোর্ড লোড হচ্ছে</p>
      <div className="card" style={{ height: 56, background: 'var(--surface-2)', borderColor: 'var(--line)' }} />
      <div className="card" style={{ height: 360, background: 'var(--surface-2)', borderColor: 'var(--line)' }} />
      <div className="card" style={{ height: 120, background: 'var(--surface-2)', borderColor: 'var(--line)' }} />
    </div>
  )
}
