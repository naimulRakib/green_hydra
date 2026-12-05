/**
 * AgroSentinel mark: a leaf with a wind line crossing it, the two things the
 * system relates (the crop and the air that reached it).
 */
export default function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="AgroSentinel logo" className="shrink-0">
      <rect width="32" height="32" rx="8" fill="var(--brand)" />
      <path
        d="M22.5 7.5C14 7.5 9.5 12 9.5 18.2c0 1.3.3 2.4.8 3.3 1 .3 2.1.4 3.2.3 6.1-.5 9.4-5.4 9-14.3Z"
        fill="#e6efe7"
      />
      <path d="M10.4 21.6C13 17.3 16.2 14 20 11.6" stroke="var(--brand)" strokeWidth="1.4" strokeLinecap="round" fill="none" />
      <path d="M5.5 24.5h9.5M8 27.5h7" stroke="#e6efe7" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}
