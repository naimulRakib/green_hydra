import { requireStaff } from '@/lib/auth/staff'

// The page itself is a client component, so the staff check lives here, on the server.
export default async function StaffOnly({ children }: { children: React.ReactNode }) {
  await requireStaff(['supervisor', 'admin'])
  return children
}
