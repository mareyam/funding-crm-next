// Who may see the Commissions tab (sidebar, phone menu, page). Lower-case emails.
export const COMMISSION_EMAILS = ['info@allstatefundpros.com', 'maryam@allstatefundpros.com'];
export const canSeeCommissions = (email?: string | null) => COMMISSION_EMAILS.includes(String(email || '').trim().toLowerCase());
