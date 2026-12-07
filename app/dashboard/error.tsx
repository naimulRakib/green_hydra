'use client'

export default function DashboardError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-xl p-4">
      <div className="alert alert-danger" role="alert">
        <p className="font-semibold">The dashboard could not load</p>
        <p className="mt-1 text-sm">Your saved data is safe. Check your connection and try again.</p>
        <button type="button" onClick={reset} className="btn-ghost mt-3">Try again</button>
      </div>
    </div>
  )
}
