// Who may see the Commissions tab (sidebar, phone menu, page) and the funded and commission cards on Home. Lower-case emails.
export const COMMISSION_EMAILS = ['info@allstatefundpros.com'];
export const canSeeCommissions = (email?: string | null) => COMMISSION_EMAILS.includes(String(email || '').trim().toLowerCase());
// Who may see PSF (Home card; checked on the server too).
export const PSF_EMAILS = ['info@allstatefundpros.com'];
export const canSeePsf = (email?: string | null) => PSF_EMAILS.includes(String(email || '').trim().toLowerCase());
