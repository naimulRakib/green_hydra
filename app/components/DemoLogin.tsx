/** Demo credentials shown on the auth pages so examiners can sign in. */
const ACCOUNTS = [
  { role: 'Farmer', email: 'farmer1@gmail.com' },
  { role: 'Field worker', email: 'worker1@agrosentinel.demo' },
  { role: 'Supervisor', email: 'supervisor@agrosentinel.demo' },
]

export default function DemoLogin() {
  return (
    <div className="rounded-lg border border-[#ecc98a] bg-[var(--warn-soft)] p-3.5 text-[14px] text-[#5c3300]">
      <p className="m-0 font-semibold">Examiner login</p>
      <p className="m-0 mt-1">Demo accounts. Every one uses the password <span className="mono select-all font-semibold">12345678</span>.</p>
      <dl className="m-0 mt-2 grid gap-1.5">
        {ACCOUNTS.map((a) => (
          <div key={a.email}>
            <dt className="text-[13px]">{a.role}</dt>
            <dd className="m-0 mono select-all font-semibold">{a.email}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
