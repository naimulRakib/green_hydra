import { signup } from '../actions/auth'
import Link from 'next/link'
import DemoLogin from '../components/DemoLogin'
import AuthShell, { Field, FormError } from '../components/AuthShell'

export const metadata = { title: 'Create an account' }

export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>
}) {
  const { error } = await searchParams

  return (
    <AuthShell
      title="Create your account"
      titleBn="নতুন একাউন্ট"
      subtitle="Register your plots and start scanning in a few minutes."
      footer={
        <>
          Already registered?{' '}
          <Link href="/login" className="font-semibold text-[var(--brand)]">Log in</Link>
        </>
      }
    >
      <DemoLogin />
      <FormError message={error} />
      <form action={signup} className="grid gap-4">
        <Field label="Email" labelBn="ইমেইল" name="email" type="email" placeholder="you@example.com" autoComplete="email" />
        <Field label="Phone number" labelBn="ফোন নম্বর" name="phone" type="tel" placeholder="017XXXXXXXX" autoComplete="tel" />
        <Field label="Password" labelBn="পাসওয়ার্ড" name="password" type="password" placeholder="At least 8 characters" autoComplete="new-password" />
        <button type="submit" className="btn-primary mt-1 w-full" style={{ minHeight: 48, fontSize: 15 }}>
          Create account
        </button>
      </form>
    </AuthShell>
  )
}
