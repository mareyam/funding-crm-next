export const metadata = { title: 'Account · Funding CRM' };

// Account screens render without the CRM frame.
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return children;
}
