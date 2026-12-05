import { login } from '../actions/auth'
import Link from 'next/link'
import DemoLogin from '../components/DemoLogin'
import AuthShell, { Field, FormError } from '../components/AuthShell'

export const metadata = { title: 'Log in' }

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>
}) {
  const { error } = await searchParams

  return (
    <AuthShell
      title="Welcome back"
      titleBn="স্বাগতম ফিরে"
      subtitle="Log in to see your plots, scans and alerts."
      footer={
        <>
          New here?{' '}
          <Link href="/signup" className="font-semibold text-[var(--brand)]">Create an account</Link>
        </>
      }
    >
      <DemoLogin />
      <FormError message={error} />
      <form action={login} className="grid gap-4">
        <Field label="Email" labelBn="ইমেইল" name="email" type="email" placeholder="you@example.com" autoComplete="email" />
        <Field label="Password" labelBn="পাসওয়ার্ড" name="password" type="password" placeholder="Your password" autoComplete="current-password" />
        <button type="submit" className="btn-primary mt-1 w-full" style={{ minHeight: 48, fontSize: 15 }}>
          Log in
        </button>
      </form>
    </AuthShell>
  )
}
