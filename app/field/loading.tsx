export default function Loading() {
  return (
    <div className="grid gap-3" aria-busy="true" aria-live="polite">
      <p className="sr-only visually-hidden">Loading</p>
      {[0, 1, 2].map((i) => (
        <div key={i} className="card" style={{ height: 88, background: 'var(--surface-2)', borderColor: 'var(--line)' }} />
      ))}
    </div>
  )
}
