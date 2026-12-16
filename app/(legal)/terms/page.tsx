import { COMPANY, Contact, LegalPage } from '@/components/legal/LegalPage';
import Link from 'next/link';

export const metadata = { title: 'Terms of Service · Allstate Fund Pros CRM' };

export default function Page() {
  return (
    <LegalPage title="Terms of Service">
      <p>These terms cover use of Allstate Fund Pros CRM, a private business tool run by {COMPANY} (&quot;we&quot;, &quot;us&quot;). By
        signing in or using an upload link, you agree to them.</p>

      <h2>Who may use it</h2>
      <p>Allstate Fund Pros CRM is for invited team members of {COMPANY} and for business owners using an upload link we send them.
        Do not share your login. You are responsible for activity on your account.</p>

      <h2>Acceptable use</h2>
      <ul>
        <li>Use the app only for {COMPANY} business.</li>
        <li>Only upload information you are allowed to share.</li>
        <li>Do not try to reach records you were not given, break security, or copy data out of the app without permission.</li>
      </ul>

      <h2>Roles</h2>
      <p>Owners can see and manage all records. Agents can see only the leads and deals assigned to them. We may change
        or remove access at any time.</p>

      <h2>Connected services</h2>
      <p>If you connect a Google account, the app reads Google Sheets and Gmail with read-only access as described in the{' '}
        <Link href="/privacy">Privacy Policy</Link>. You can disconnect at any time.</p>

      <h2>AI suggestions</h2>
      <p>The app can use AI to read documents and emails and suggest updates. Suggestions can be wrong. Check them before
        relying on them; nothing is changed until a person approves it.</p>

      <h2>No funding guarantee or advice</h2>
      <p>Scores, lender matches, commissions and reports in the app are estimates to help our work. They are not a
        promise of funding, approval or terms, and they are not financial, legal or tax advice.</p>

      <h2>Availability</h2>
      <p>We work to keep the app running and the data safe, but it is provided &quot;as is&quot; and may sometimes be
        unavailable or contain errors.</p>

      <h2>Limitation of liability</h2>
      <p>To the extent the law allows, {COMPANY} is not liable for indirect or lost-profit damages from using the app.</p>

      <h2>Changes</h2>
      <p>We may update these terms. The date at the top shows the latest version. Continued use means you accept them.</p>

      <h2>Contact</h2>
      <p>Questions: <Contact />.</p>
    </LegalPage>
  );
}
