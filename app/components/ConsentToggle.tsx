'use client'

import { useState } from 'react'
import { createClient } from '../utils/supabase/client'

export default function ConsentToggle({ farmerId, initialConsent }: { farmerId: string, initialConsent?: boolean }) {
  const [consent, setConsent] = useState(!!initialConsent)
  const [loading, setLoading] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const supabase = createClient()

  const handleToggle = async () => {
    setLoading(true)
    setSaveError(false)
    const newConsent = !consent
    const { error } = await supabase
      .from('farmers')
      .update({ data_sharing_consent: newConsent })
      .eq('id', farmerId)

    if (error) setSaveError(true)
    else setConsent(newConsent)
    setLoading(false)
  }

  return (
    <div className="flex items-center gap-2 mt-2">
      {/* A real switch: named, announced on/off, keyboard-focusable with a visible ring,
          and a 44px tap area (the ::after is invisible padding around the 40x20 track). */}
      <button
        type="button"
        role="switch"
        aria-checked={consent}
        aria-label="Share my scan data for research · গবেষণার জন্য আমার স্ক্যান ডেটা শেয়ার করুন"
        onClick={handleToggle}
        disabled={loading}
        className={`w-10 h-5 shrink-0 rounded-full relative transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)] after:absolute after:-inset-3 after:content-[''] ${consent ? 'bg-green-600' : 'bg-gray-400'}`}
      >
        <span
          className={`absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform duration-200 ${consent ? 'translate-x-5' : 'translate-x-0'}`}
        />
      </button>
      <span className="text-xs text-gray-500 font-medium">
        {consent ? 'ডেটা শেয়ারিং চালু আছে 🌍' : 'ডেটা শেয়ারিং বন্ধ 🔒'}
      </span>
      {saveError && (
        <span role="alert" className="text-xs font-semibold text-[var(--danger)]">
          Could not save. Try again. · সংরক্ষণ হয়নি।
        </span>
      )}
      {loading && <span className="w-3 h-3 ml-2 border-2 border-green-500 border-t-transparent rounded-full animate-spin"></span>}
    </div>
  )
}
