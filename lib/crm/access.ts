// Who may see the Commissions tab (sidebar, phone menu, page). Lower-case emails.
export const COMMISSION_EMAILS = ['info@allstatefundpros.com', 'maryam@allstatefundpros.com'];
export const canSeeCommissions = (email?: string | null) => COMMISSION_EMAILS.includes(String(email || '').trim().toLowerCase());
// Who may see PSF (Home card; checked on the server too).
export const PSF_EMAILS = ['info@allstatefundpros.com', 'christine@allstatefundpros.com'];
export const canSeePsf = (email?: string | null) => PSF_EMAILS.includes(String(email || '').trim().toLowerCase());
