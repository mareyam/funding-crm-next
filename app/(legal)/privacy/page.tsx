import { COMPANY, Contact, LegalPage } from '@/components/legal/LegalPage';

export const metadata = { title: 'Privacy Policy · Allstate Fund Pros CRM' };

export default function Page() {
  return (
    <LegalPage title="Privacy Policy">
      <p>Allstate Fund Pros CRM is a private business tool run by {COMPANY} (&quot;we&quot;, &quot;us&quot;). Our staff use it to manage
        business funding applications, lenders and offers. This policy explains what information the app handles and how.</p>

      <h2>Who uses the app</h2>
      <p>Only people we invite (our owners and agents) can sign in. Business owners who send us documents through an
        upload link can add files to their own application, but they cannot see anything else.</p>

      <h2>Information we handle</h2>
      <ul>
        <li><b>Account details:</b> name, email address and sign-in information for each team member.</li>
        <li><b>Business applicants:</b> business name and details, contact name, phone and email, requested amount,
          and financial details such as revenue, bank balances, credit score and time in business.</li>
        <li><b>Documents:</b> files such as applications, bank statements, IDs and voided checks.</li>
        <li><b>Lender information:</b> lender names, contacts, guidelines, submissions and offers.</li>
        <li><b>Activity:</b> history of changes, tasks and notes, kept for the audit log.</li>
      </ul>

      <h2>Google account data</h2>
      <p>If an owner chooses to connect a Google account, the app asks only for read-only access:</p>
      <ul>
        <li><b>Google Sheets (read only):</b> to copy rows from sheets the owner picks into the CRM.</li>
        <li><b>Gmail (read only):</b> to read the subject, sender and short preview of emails, so they can be attached
          to the matching lead or deal and to suggest updates for a person to approve.</li>
      </ul>
      <p>The app never sends, deletes or changes emails or sheets. Google access tokens are stored encrypted. You can
        disconnect at any time in the app or in your Google account settings.</p>
      <p>Allstate Fund Pros CRM&apos;s use and transfer of information received from Google APIs will adhere to the{' '}
        <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">Google API Services User Data Policy</a>,
        including the Limited Use requirements. We do not sell Google data, use it for advertising, or let people read it
        except as needed to run the app, for security, or as required by law.</p>

      <h2>AI processing</h2>
      <p>When a team member asks the app to read a document or check emails, that content is sent to an AI service
        (Anthropic&apos;s Claude, or OpenAI while Claude is being set up) to pull out details such as revenue or a suggested
        task. Results are only suggestions until a person saves or approves them.</p>

      <h2>How we use information</h2>
      <p>Only to run the CRM: reviewing applications, matching them to lenders, sending submissions, tracking offers and
        commissions, and keeping records. We do not sell personal information.</p>

      <h2>Where it is stored and who can see it</h2>
      <p>Data is stored with our hosting providers (Supabase for the database and files, Vercel for the website).
        Access is limited by role: owners can see all records; agents see only the leads and deals assigned to them.
        Connections are encrypted.</p>

      <h2>Sharing</h2>
      <p>We share an application with a lender only when we submit it for funding. We also use the service providers
        named above. We may disclose information if required by law.</p>

      <h2>Keeping and deleting data</h2>
      <p>We keep records while they are needed for our business and legal obligations. To ask for access to, correction
        of, or deletion of your information, contact <Contact />.</p>

      <h2>Changes</h2>
      <p>We may update this policy. The date at the top shows the latest version.</p>

      <h2>Contact</h2>
      <p>Questions about this policy: <Contact />.</p>
    </LegalPage>
  );
}
