// Version control: every change to the CRM, newest first. Add an entry with every change (what changed, in short,
// and the GitHub commit). Shown on the Version control page in the sidebar.
export type Change = { date: string; title: string; what: string[]; before?: string; commits: string[] };
export const REPO = 'https://github.com/mareyam/funding-crm-next';

export const CHANGES: Change[] = [
  {
    date: '2026-12-18', title: 'Tables and board use the full screen width',
    before: 'Pages stopped at 1440px wide, so on big monitors the Deals table and board left an empty strip on the right.',
    what: ['Any page with a table or board now stretches across the whole screen', 'Other pages (forms, settings) keep their normal width'],
    commits: ['b97d076'],
  },
  {
    date: '2026-12-18', title: 'Tables and board scroll on their own, headers stay fixed',
    before: 'Long tables (Deals, Leads, Submissions…) and the Deals board scrolled the whole page, so the column headers and stage names went off screen.',
    what: ['Every table scrolls inside its own box (sideways and down) with the header row fixed at the top', 'Page buttons stay pinned at the bottom of the table', 'Deals board: scrolls inside its box with each stage name fixed at the top of its column', 'Phones keep the normal page scroll'],
    commits: ['7ad7cdc'],
  },
  {
    date: '2026-12-18', title: 'Lenders: 8 duplicates merged into the main names',
    before: 'Some lenders were in the list twice under different names (e.g. AVION and Avion Funding), so their submissions were split.',
    what: ['Avion Funding → AVION, LENDINI / QUICK FIX → LENDINI, GFE → GFE REVERSE, Fundamental → FUNDAMENTAL REVERSE, NEXI FINANCE → NEXI', '11 submissions and 2 offers moved to the main name; nothing deleted', 'AVION and NEXI switched to active', '121 → 116 lenders', 'Then (confirmed by Maryam): VELOCITY CASH → VELOCITY, MONTIUM/EPIC and Montium Advance (Epic desk) → EPIC ADVANCE; 4 more submissions moved; 116 → 113 lenders'],
    commits: [],
  },
  {
    date: '2026-12-18', title: 'Visible scrollbars and more page buttons',
    before: 'Scrollbars were hidden (stage bar, filter chips, tabs), so mouse users could not scroll sideways; Tasks, Review, Lender fit, Version control and the deal History tab showed every row on one long page.',
    what: ['Thin scrollbars are always shown on every scrolling box (tables, stage bar, filter chips, board, menus)', 'Page buttons (25 / 50 / 100 / All) added to Tasks, Review, Lender fit, Version control and the deal History and Activity lists'],
    commits: ['4c02ce7'],
  },
  {
    date: '2026-12-18', title: 'Gmail is the only source of lender statuses',
    before: 'Submission statuses came from three places: Gmail, the SUBMISSION PAGE 2026 sheet import, and manual edits, with no way to tell which.',
    what: ['Lender emails are read from info@allstatefundpros.com (new emails within 1-2 minutes, plus an hourly catch-up)', 'SUBMISSION PAGE 2026 and other submission sheets are no longer imported or watched; only the lender criteria sheet is read', 'Each status shows a tag: green "✓ Gmail" (confirmed by the lender email, with the email saved), amber "Sheet" or grey "Manual"', 'Our own emails to a lender add "✓ Sent [date]" as proof the file went out', 'Owner-only audit (/api/crm/status-audit) lists statuses not confirmed by Gmail and checks the Google connections; it changes nothing'],
    commits: ['13ff9be'],
  },
  {
    date: '2026-12-18', title: 'Submissions: each filter row on one line',
    before: 'The Stage now chips wrapped onto a second line (Funded, Declined).',
    what: ['Stage now and Status chips each stay on one line', 'If they do not fit, the row slides sideways with no visible scrollbar'],
    commits: ['c7c944b'],
  },
  {
    date: '2026-12-18', title: 'Deal page: stage bar on one line',
    before: 'Long stage names (Application Received, Offer Not Accepted...) wrapped onto two lines, so the bar looked uneven.',
    what: ['Every stage name stays on one line and the bars line up', 'If the stages do not fit, the bar scrolls sideways with no visible scrollbar'],
    commits: ['d0951b5'],
  },
  {
    date: '2026-12-18', title: 'Stopped CRM writes to the Temp inbox sheet',
    before: 'The CRM rewrote Sheet1 of "Temp sheets for claude" with the latest 100 inbox emails on every new email and hourly.',
    what: ['The CRM no longer writes that sheet (or any inbox sheet)', 'The scheduler "WEBOOK: update submission sheet with gmails" updates it instead', 'Gmail tracking of submission statuses inside the CRM keeps working'],
    commits: ['26a6cfc'],
  },
  {
    date: '2026-12-18', title: 'Emails: BCC Christine too',
    before: 'CRM emails had only maryam@allstatefundpros.com in BCC.',
    what: ['Every CRM email (lender submissions, stip replies, nurture) now BCCs maryam@ and christine@allstatefundpros.com', 'Test emails still go to Maryam only'],
    commits: ['4f996c0'],
  },
  {
    date: '2026-12-17', title: 'Emails: send directly from info@, BCC Maryam',
    before: 'Lender submissions and stip replies were only saved as Gmail drafts in the connected account (christine@). No BCC.',
    what: ['Every CRM email (lender submissions, stip replies, nurture) is from info@allstatefundpros.com with maryam@allstatefundpros.com in BCC', 'Lender submissions and stip replies are sent straight away once the direct-send switch is on (off until a test email to Maryam checks out)', 'Deal notes say "Email sent ... (BCC Maryam)" instead of "Gmail draft made"'],
    commits: ['6fc8803'],
  },
  {
    date: '2026-12-17', title: 'Submissions: tidy filter panel',
    before: 'Filter chips were large, wrapped onto a stray second line, and labels did not line up.',
    what: ['Filters sit in one bordered panel with aligned labels (Stage now / Status / Dates)', 'Smaller, same-height pills with a colour dot and count', 'Dates on one line: Sent and Last update, with the shown count and Clear filters on the right'],
    commits: ['b7e440c'],
  },
  {
    date: '2026-12-17', title: 'Submissions: coloured Stage now and Status filter chips',
    before: 'All filter chips were the same grey.',
    what: ['Each stage and status has its own colour and dot (blue submitted, amber in review, green approved/funded, red declined/not approved, purple offers, orange offer not accepted, teal offer accepted, pink killed)', 'Picked chips fill with their colour'],
    commits: ['8561a36'],
  },
  {
    date: '2026-12-17', title: 'Submissions: Stage now + Status filters (pick several), date filters, roomier Sent column',
    before: 'Only one status could be picked at a time; no stage or date filters; the Sent column was cramped.',
    what: [
      '"Stage now" chip row and "Status" chip row: click several in each, and use both together',
      'Date filters for Sent and for "Where it stands" (last update date), plus Clear filters and a shown count',
      'Sent column: date on one line, "Waiting N days" below, no wrapping; columns get even widths',
    ],
    commits: ['a1d39de'],
  },
  {
    date: '2026-12-17', title: 'Submissions: "Stage now" is its own plain column',
    before: 'The deal stage was a coloured badge under the business name.',
    what: ['New "Stage now" column next to Deal shows the current stage as plain text', 'Badge removed'],
    commits: ['2c34a91'],
  },
  {
    date: '2026-12-17', title: 'Inbox log moved to the "Temp sheets for claude" sheet, now the newest 100 emails',
    before: 'The log of the last 50 emails was written to the "temp sheet for claude" tab of SUBMISSION PAGE 2026.',
    what: [
      'Writes only Sheet1 of the separate "Temp sheets for claude" spreadsheet, same December 2026 look',
      'Reads the newest 100 inbox emails (read only) and refreshes when a new email arrives',
      'SUBMISSION PAGE 2026 is no longer written by this',
    ],
    commits: ['0f8c6f9'],
  },
  {
    date: '2026-12-17', title: '"temp sheet for claude" now built from the last 50 emails in Christine\'s inbox',
    before: 'The tab was built from the CRM\'s December lender lines.',
    what: [
      'Reads the newest 50 inbox emails (read only); Claude picks out business, lender, where it stands (D) and the lender\'s answer / decline reason (E)',
      'Tab is cleared and rewritten in the December 2026 layout: one yellow row per deal, one row per lender; rep, contact and stage from the CRM when the deal is there',
      'Refreshes after every Gmail check, only when a new email arrived; CRM data is not changed',
    ],
    commits: ['0f1a1bb'],
  },
  {
    date: '2026-12-17', title: 'Submissions show where each lender stands + Gmail updates the "temp sheet for claude" tab',
    before: 'Submissions showed one long note; nothing was written back to the submission sheet.',
    what: [
      'Submissions: deal stage now, lender, "Where it stands" (SUBMITTED / PORTAL …) and "Lender answer / decline reason" in their own columns',
      'After every Gmail check (instant + hourly) the CRM rewrites ONLY the "temp sheet for claude" tab in the December layout: C lender, D status, E decline reason, F deal stage, G funded',
      'Writes only when something changed; no other tab is touched',
    ],
    commits: ['7f34a51'],
  },
  {
    date: '2026-12-17', title: 'Lender criteria sheet auto-sync turned on',
    before: 'Lenders only changed when imported by hand.',
    what: [
      'Sync is ON: editing LENDER CRITERIA 2.0 updates CRM lenders right away (Google Drive alert, plus an hourly check)',
      'First run: 3 real updates (Bitty portal, Fyncap daily balance, CreditBench revenue); no lenders added or deleted; 118 lenders',
      'Safe matching: tagged names like "Mantis Funding (1)" match MANTIS; names that could be two lenders (Velocity Cash Group, NewCo Capital Group LOC) are skipped',
      'Keeps CRM-typed notes, ignores spacing-only and unchanged values; 0.5 years in business = 6 months',
    ],
    commits: ['da20619'],
  },
  {
    date: '2026-12-17', title: 'Lender sheet auto-sync, Funding Book stats, all-time Reports, full history',
    before: 'Lenders were imported once by hand; Reports opened on this month and the last 6 months; no Funding Book source/lead stats; this page only had hand-written entries.',
    what: [
      'Lender criteria sheet: dry run shows every change first; once on, an edit to the sheet updates CRM lenders (Google Drive alert + hourly check). Read only, nothing deleted',
      'Reports: "From the Funding Book" — funded by source (new / renewal / returning) and where the leads came from, with a period picker (all time by default)',
      'Reports open on all time: KPIs, rep table and the monthly chart cover every month',
      'Version control: full GitHub history since the first commit, grouped by day',
    ],
    commits: ['e583a07'],
  },
  {
    date: '2026-12-17', title: 'Pages of 50, date filters on Deals, Funded by source',
    before: 'Long lists showed every row at once (Nurture stopped at 400); Deals had only a Month filter; no funded-by-source view.',
    what: [
      'Lists show 50 rows a page (25 / 50 / 100 / All): Deals, Leads, Contacts, Offers, Submissions, Documents, Intake, Jotform, Lenders, Commissions, Run log, Dead letters, Nurture',
      'Deals: date filter by Created date, Last activity or Funded date (From / To + quick ranges)',
      'Reports: new "Funded by source" table (fundings, merchants, funded $, share, commission)',
      'Commissions: Source column on each funding',
    ],
    commits: ['92e65b4'],
  },
  {
    date: '2026-12-17', title: 'Funding box easier to read + Version control page',
    before: 'Funding details were one long line of small grey text on green.',
    what: [
      'Deal page: funding shown as a clear table (funder, amount, points, commission, dates, rep, paid)',
      'Totals at the top: funded, number of fundings, commission',
      'New sidebar item "Version control" (this page): every change, in short, with its GitHub link',
    ],
    commits: ['c123911'],
  },
  {
    date: '2026-12-17', title: 'Edit fundings, funder + rep, Renewal follow-up, renewal alerts',
    before: 'Fundings could not be changed after saving; the rep was always the deal owner; 2 nurture automations; no renewal alerts.',
    what: [
      'Owners: "Edit" on each funding (every change is written to the deal history)',
      'Mark Funded: "Funder / lender" and "Rep (assigned to the deal)", incl. Jean and Jasmine',
      'Board and list show the funder',
      'Nurture: 3rd automation "Renewal follow-up" (5 emails, 14 days, drafts until Approve)',
      'Bell alert to deal owner, rep and owners when a deal qualifies for renewal',
    ],
    commits: ['bfe5b81', '8ea7c04'],
  },
  {
    date: '2026-12-17', title: 'Several fundings per deal',
    before: 'One funding per deal; a second funding replaced the first.',
    what: [
      'Each funding keeps its own lender, points, commission (to the cent) and rep',
      'Home, Commissions and Reports count every funding',
      'Restored Glamour by Arony: Wide Merchant $5,000',
    ],
    commits: ['9026954'],
  },
  { date: '2026-12-17', title: '15-minute background sync', what: ['Sheet, Gmail, Jotform and renewals checked every 15 minutes'], commits: ['7f9e651'] },
  { date: '2026-12-17', title: 'Mark Funded + Renewals', what: ['Mark Funded button on every deal', 'Renewals column and tag', 'Deal moves to Renewals at 50% of the term'], commits: ['029d30d', 'cb5202c'] },
  { date: '2026-12-17', title: 'Source tags on deals', what: ['Each deal shows where it came from (Sheet, Gmail, Jotform)'], commits: ['43932dc'] },
  { date: '2026-12-17', title: 'Sheet sync: notes, revenue and lead source', what: ['Deal notes, lender notes, revenue, time in business and lead source come in from the sheet'], commits: ['32c331d', 'beee9c1'] },
  { date: '2026-12-16', title: 'Documents: bank statement month 4 + stipulations', what: ['Two new document rows on every product'], commits: ['9444d24'] },
  { date: '2026-12-16', title: 'Home: pipeline value', what: ['Pipeline = approved deals not yet closed, best live offer each'], commits: ['1850ef5'] },
  { date: '2026-12-16', title: 'Renamed to Allstate Fund Pros CRM', what: ['New name across the app'], commits: ['64b401c'] },
  { date: '2026-12-15', title: 'Nurture: Get bank statements', what: ['2nd automation: 8 emails over 4 weeks, stops on reply or statements'], commits: ['07fbcbb', 'f81698a'] },
  { date: '2026-12-15', title: 'Everyone sees all deals', what: ['Only the deal owner or an owner can change a deal'], commits: ['1e3d40e'] },
];
