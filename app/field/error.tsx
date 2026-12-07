'use client'

export default function FieldError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="alert alert-danger" role="alert">
      <p className="font-semibold">Something went wrong · কিছু ভুল হয়েছে</p>
      <p className="mt-1 text-sm">Your other work is safe. Try again, and if it keeps happening tell your supervisor.</p>
      <button type="button" onClick={reset} className="btn-ghost mt-3">Try again · আবার চেষ্টা করুন</button>
    </div>
  )
}
