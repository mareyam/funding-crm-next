// Turned off (user, 12/18): the CRM never writes Google Sheets. The user's own scheduler
// ("WEBOOK: update submission sheet with gmails") updates the inbox sheet.
export async function POST() {
  return Response.json({ error: 'The CRM no longer writes Google Sheets. The scheduler updates that sheet.' }, { status: 410 });
}
