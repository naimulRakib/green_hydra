import { redirect } from 'next/navigation'

// The old pitch deck made claims the prototype cannot back up. The research
// page now presents the method with links to the code.
export default function SlidePage() {
  redirect('/research')
}
