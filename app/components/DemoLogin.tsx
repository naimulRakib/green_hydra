/** Demo credentials shown on the auth pages so examiners can sign in. */
export default function DemoLogin() {
  return (
    <div className="rounded-lg border border-[#ecc98a] bg-[var(--warn-soft)] p-3.5 text-[14px] text-[#5c3300]">
      <p className="m-0 font-semibold">Examiner login · পরীক্ষকদের জন্য</p>
      <p className="m-0 mt-1">To log in now, use:</p>
      <dl className="m-0 mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        <dt>Email</dt><dd className="m-0 mono select-all font-semibold">farmer1@gmail.com</dd>
        <dt>Password</dt><dd className="m-0 mono select-all font-semibold">12345678</dd>
      </dl>
    </div>
  )
}
