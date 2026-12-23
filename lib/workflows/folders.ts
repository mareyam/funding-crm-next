/** The Nurture folders. Each has one email workflow (email_workflows.folder; same list in 20261224000048_workflow_folder.sql). */
export const FOLDERS: Record<string, string> = {
  offer: 'Offer follow-up', statements: 'Get bank statements', stage_docs: 'Missing Bank Statements', stage_ona: 'Offer Not Accepted', stage_review: 'In Underwriting',
  stage_accepted: 'Offer Accepted', stage_funded: 'Funded', renewal: 'Renewal follow-up', lender_outreach: 'New Lender Outreach',
};
