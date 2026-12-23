// The 9 nurture sequences, word for word from nurture-templates.md (user, 12/23). Change the wording only here.
// lib/nurture/templates.ts reads this text: "N. Name" starts a sequence, "Day N: subject" starts an email,
// each line is a paragraph, and lines that start with "* " or "1. " are a list.
export const TEMPLATE_TEXT = `
1. Offer follow-up
Day 1: Your offer for {BUSINESS}
Hi {FIRST-NAME},
Thanks for giving us the chance to review {BUSINESS}. I wanted to make sure your offer didn't get buried in your inbox.
Would you like to go through the amount, the payment and the total cost together? It takes about 10 minutes. Reply with a good time, or call me at [Phone].
Day 3: What would make this offer work?
Hi {FIRST-NAME},
When an offer sits for a few days, it's usually because of one of these:

* The payment is too high
* The amount isn't right
* The term is too short
* The timing is off

Which is closest for you? A one-word reply is enough, and I'll see what can be changed.
Day 5: Questions to ask about any offer
Hi {FIRST-NAME},
If you're comparing offers, ask each funder for these:

1. The total amount you'll pay back
2. The payment amount and how often it's taken
3. Every fee, and whether it comes out of your funding
4. What happens if you pay early

I'm happy to answer all four for ours. Want me to send them over?
Day 7: Does the payment fit your cash flow?
Hi {FIRST-NAME},
A good offer still has to work in your slow weeks. If you tell me what payment would feel comfortable, I'll check whether we can get closer to it.
I can't promise a change, but I'll give you a straight answer.
Day 9: Have your plans changed?
Hi {FIRST-NAME},
Do you still need funding for {BUSINESS}, or has something changed? If you need a different amount, or a later start, tell me and I'll work from that.
Day 11: Yes, no or later?
Hi {FIRST-NAME},
I don't want to keep emailing if this isn't useful. Just reply with one word:

* Yes: let's talk about the offer
* Later: check back with me next month
* No: close my file

Day 14: My last email about this offer
Hi {FIRST-NAME},
I haven't heard back, so this is my last follow-up for now. If you want to pick this up later, reply here. We may need newer bank statements, and the terms could be different.
Wishing you and {BUSINESS} a good season ahead.
2. Get bank statements
Day 1: What we need to review {BUSINESS}
Hi {FIRST-NAME},
To see what funding {BUSINESS} may qualify for, we need your last [3] months of business bank statements.
Upload them here: [Upload link]
Please send the full PDFs from your bank, with every page included.
Day 3: Why we ask for bank statements
Hi {FIRST-NAME},
It's fair to ask why we need your statements. They show your deposits, balances and current payments, so we can look for an amount your business can realistically afford.
You can upload them here: [Upload link]
Any concerns about sharing them? Reply and I'll answer.
Day 5: How to download your statements
Hi {FIRST-NAME},
With most banks, this takes a few minutes:

1. Log in on a computer
2. Open your business checking account
3. Choose "Statements" or "Documents"
4. Download the last [3] months as PDFs
5. Upload them here: [Upload link]

If you get stuck, tell me which bank you use and I'll try to help.
Day 7: What are you hoping to fund?
Hi {FIRST-NAME},
Is the funding for inventory, payroll, equipment or something else? Knowing the goal helps me look for the right fit.
Reply with a line or two, and attach your statements if you have them handy.
Day 9: What happens after you send them
Hi {FIRST-NAME},
Here's what to expect once we have your statements:

1. We review your deposits and balances
2. I contact you if anything is unclear
3. We go over any options you qualify for

You're not committed to anything by sending them. Upload here: [Upload link]
Day 11: Is something holding you up?
Hi {FIRST-NAME},
Are you missing a statement, short on time or unsure about funding? Let me know which one it is. If you only have some of the months, send those and we'll sort out the rest.
Day 14: Should I close your request?
Hi {FIRST-NAME},
I haven't received your statements, so I'll stop following up for now. If you'd still like a review, your link is here: [Upload link]
You can also reply "later" and I'll check in next month.
3. Missing Bank Statements
Day 1: Your file is missing bank statements
Hi {FIRST-NAME},
We've started your file for {BUSINESS}, but we can't move it forward without these statements: [Missing months].
Please upload the full PDFs here: [Upload link]
Day 3: Still needed: [Missing months]
Hi {FIRST-NAME},
Your file is on hold until we have your statements for [Missing months]. Already sent them? Reply and let me know, and I'll look for them.
Otherwise, upload them here: [Upload link]
Day 5: A quick check before you upload
Hi {FIRST-NAME},
These are the usual reasons statements get sent back:

* Pages are missing, even blank ones
* They're screenshots instead of PDFs
* They're from a personal account
* The business name or account number is cut off

If yours look good, upload them here: [Upload link]
Day 7: Can I help you get these?
Hi {FIRST-NAME},
If you're having trouble getting your statements, your bank can usually send copies, and your bookkeeper may already have them.
Would a quick call help? Reach me at [Phone].
Day 9: Your file is still on hold
Hi {FIRST-NAME},
We're still waiting for [Missing months]. Once they're in, we can continue the review. If your statements get too old, we may have to ask for newer ones.
Upload here: [Upload link]
Day 11: Do you still want us to review your file?
Hi {FIRST-NAME},
Reply with whichever fits:

* Sending: you'll upload them this week
* Help: you need a hand
* Stop: you no longer need funding

Day 14: Closing your file for now
Hi {FIRST-NAME},
We didn't receive the missing statements, so I'm closing your file for now. If you still want funding, send them whenever you're ready and I'll ask to have it reopened: [Upload link]
4. Offer Not Accepted
Day 1: Thanks for considering our offer
Hi {FIRST-NAME},
I understand our offer wasn't the right fit, and I appreciate you taking the time to look at it.
Would you tell me the main reason? It could be the cost, payment, amount, term or timing. If there's something we can change, I'll look into it.
Day 3: If the payment was the problem
Hi {FIRST-NAME},
If the payment was too high, a smaller amount or a different term may bring it down. A longer term can also raise the total cost, so I'd show you both numbers side by side.
What payment would work for {BUSINESS}?
Day 5: Did you find another option?
Hi {FIRST-NAME},
Did you go with another funder? If so, I hope it works out well. If you're still deciding, I'm happy to help you compare the total payback, fees and payment schedule.
Day 7: Would a smaller amount help?
Hi {FIRST-NAME},
You don't have to take the full amount to cover your most important need. What would you fund first if you started smaller?
Send me a number and I'll check what's possible.
Day 9: Has anything changed at {BUSINESS}?
Hi {FIRST-NAME},
If your sales have grown or you've paid down a balance, it may be worth another review. Newer statements could change what you qualify for, though I can't guarantee a better offer.
Want me to take another look?
Day 11: When should I check back?
Hi {FIRST-NAME},
If now isn't the time, when would be better?

* Next month
* In 3 months
* Not interested

Reply with your choice and I'll follow it.
Day 14: I'll leave this with you
Hi {FIRST-NAME},
This is my last note about the offer. Thank you again for considering us. If {BUSINESS} needs funding in the future, reply here and we'll start with a fresh review.
5. In Underwriting
Stop this sequence as soon as a decision is made.
Day 1: Your file is in review
Hi {FIRST-NAME},
Good news: your file for {BUSINESS} is now with underwriting. They're reviewing your application and bank statements.
If we don't have your driver's license yet, please upload a clear photo of the front and back here: [Upload link]
I'll contact you if they need anything else.
Day 3: What underwriting looks at
Hi {FIRST-NAME},
While you wait, here's what's usually being checked:

* Your monthly deposits
* Your average balance
* Any current advances or loans
* Your business and ID details

If anything has changed since you applied, please tell me now so it doesn't cause a delay.
Day 5: Have we asked you for anything?
Hi {FIRST-NAME},
Your file is still in review. Please check your email and texts for any requests from us, since a missing document can hold things up.
Not sure if you owe us something? Reply and I'll check.
Day 7: Please check with us before taking new funding
Hi {FIRST-NAME},
If you're thinking about taking another advance or loan during the review, please talk to me first. It could change what you qualify for.
If you've already taken one, let me know so your file is accurate.
Day 9: Your file is still open
Hi {FIRST-NAME},
I know waiting is frustrating when you have plans to make. We don't have a final decision yet, and I'll contact you when we do.
If you have a deadline, reply with the date so I can let the team know.
Day 11: Get ready for a decision
Hi {FIRST-NAME},
We can't promise an approval, but it helps to know these ahead of time:

* The amount you really need
* The payment you can comfortably afford
* What you'd use the funds for first

Send me your answers and I'll add them to your file.
Day 14: Let's go over your file
Hi {FIRST-NAME},
Your review has taken longer than we'd like, and I'm sorry for the wait. Can we have a quick call so I can explain what's still open?
Send me a good time, or call [Phone].
6. Offer Accepted
Stop this sequence once the deal is funded.
Day 1: Congratulations! Here's what's next
Hi {FIRST-NAME},
Congratulations on accepting your offer! Here are the next steps:

1. You receive your agreement
2. You review and sign it
3. We complete the final checks
4. Your funds are sent if everything is approved

Please watch your inbox for the agreement.
Day 3: Before you sign your agreement
Hi {FIRST-NAME},
Please read the full agreement before signing, and make sure you understand:

* The amount you'll receive after fees
* The total you'll pay back
* The payment amount and schedule
* What happens if you miss a payment

If anything looks different from what we discussed, call me before you sign.
Day 5: Have these ready
Hi {FIRST-NAME},
To avoid delays, please have these ready:

* Driver's license
* Voided business check
* Most recent bank statement
* [Any other required item]

Upload them here: [Upload link]
Day 7: Any questions about the agreement?
Hi {FIRST-NAME},
If you haven't signed yet, is there something you'd like explained? You're also welcome to have your accountant or attorney look it over.
I'm at [Phone] if it's easier to talk.
Day 9: What's left on your file
Hi {FIRST-NAME},
We still need the following to finish: [Outstanding items].
If you've already sent everything, reply "done" and I'll double-check.
Day 11: Do you still want to go ahead?
Hi {FIRST-NAME},
Your funding isn't complete yet, so I wanted to check in. Do you still want to move forward? If you're having second thoughts, tell me what changed and we can talk it through.
Day 14: Let's decide what to do with your file
Hi {FIRST-NAME},
Your accepted offer is still not finalized. Please reply with one of these:

* Finish: help me complete the last steps
* Change: I'd like to discuss the terms
* Cancel: I no longer want this

If too much time passes, we may need to review your file again.
7. Funded
Day 1: Congratulations, {BUSINESS} is funded!
Hi {FIRST-NAME},
Congratulations! Thank you for trusting us with your funding.
Please check that the money has reached your account and that the amount matches your agreement. If anything looks wrong, call me at [Phone].
Day 3: Keep your payments simple
Hi {FIRST-NAME},
Three habits can help you avoid missed payments:

* Add your payment dates to your calendar
* Keep a cushion in the payment account
* Tell us before you change banks

Your payment amount and schedule are in your agreement. Need a copy? Just reply.
Day 5: Is the funding doing its job?
Hi {FIRST-NAME},
Have you been able to put the funds to work? I'd love to hear how it's helping {BUSINESS}, and if something hasn't gone as planned, I'd like to know that too.
Day 7: How did we do?
Hi {FIRST-NAME},
How was your experience with us? What went well, and what could we do better?
You can reply here, or leave an honest review: [Review link]
Day 9: If a payment is ever a problem
Hi {FIRST-NAME},
Every business has slow weeks. If you think you may miss a payment, contact us before it's due so we can talk about what may be possible.
Call [Phone] or reply to this email. It's much easier to help early.
Day 11: Know another business owner?
Hi {FIRST-NAME},
Do you know another business owner who's looking for funding? With their permission, send me their name and number, or give them mine: [Phone].
Thank you for thinking of us.
Day 14: I'm here when you need me
Hi {FIRST-NAME},
You're all set, so I'll stop the regular emails. Save my number for questions about your payments, balance or future plans: [Phone].
Thank you again, and I'm rooting for {BUSINESS}.
8. Renewal follow-up
Day 1: You've reached your renewal point
Hi {FIRST-NAME},
You're about halfway through your current term, so {BUSINESS} may be eligible for a renewal review. Approval isn't guaranteed, but I can check your options.
Do you need extra working capital right now?
Day 3: How a renewal works
Hi {FIRST-NAME},
With many renewals, part of the new funding pays off your current balance and you receive the rest. Before you decide, ask to see:

* Your current balance
* The cash you'll actually receive
* The new total payback
* The new payment

I'll go through each number with you. Want me to start?
Day 5: What would you do with more capital?
Hi {FIRST-NAME},
A renewal makes the most sense when there's a clear use for it, such as inventory for a busy season, equipment or a new job.
What's next for {BUSINESS}? Tell me the goal and the amount you have in mind.
Day 7: What we need for a renewal review
Hi {FIRST-NAME},
To check your options, please send:

* Your last [3] months of business bank statements
* The amount you'd like
* What you'd use it for

Upload here: [Upload link]
Day 9: Should you renew now or wait?
Hi {FIRST-NAME},
Renewing isn't always the right move. If cash flow is comfortable and you don't have a specific need, waiting could cost you less.
If you're unsure, let's look at the numbers together. Does [day/time] work?
Day 11: Would you like a renewal review?
Hi {FIRST-NAME},
A one-word reply is all I need:

* Yes: review my options
* Later: check back in 30 days
* No: I don't need more funding

Day 14: Last note about your renewal
Hi {FIRST-NAME},
I'll stop following up about a renewal for now. Your current agreement stays the same, and there's nothing you need to do.
If you'd like a review later, reply here or call [Phone].
9. New Lender Outreach
Day 1: Introducing Allstate Fund Pros
Hi {FIRST-NAME},
I'm [Your name] with Allstate Fund Pros. We help small businesses find working capital, and we're looking to add funding partners.
I'd like to learn whether {LENDER} is a fit for our merchants. Who handles new broker or ISO relationships?
Day 3: What does your ideal deal look like?
Hi {FIRST-NAME},
I only want to send you files that fit. Could you share your:

* Minimum monthly revenue
* Minimum time in business
* Minimum credit score
* Restricted industries and states
* Funding range and positions you take

A guideline sheet works too.
Day 5: A little about our deals
Hi {FIRST-NAME},
Here's a quick picture of what we work with:

* Typical request: [Range]
* Common industries: [Industries]
* Main states: [States]
* Average monthly volume: [Number of deals]

Does that overlap with what you're looking for?
Day 7: How do you like files submitted?
Hi {FIRST-NAME},
If we work together, I'd like our files to arrive complete. Do you prefer email or a portal, and which documents do you need up front?
Please also send your partner agreement so we can review it.
Day 9: Could we talk for 15 minutes?
Hi {FIRST-NAME},
A short call would help us both see if this makes sense. I'd like to cover your guidelines, turnaround times, commissions and renewals.
Are you free [Option 1] or [Option 2]?
Day 11: Is there someone better to contact?
Hi {FIRST-NAME},
If you don't handle new partners, could you point me to the right person? A name or email would be a big help.
Day 14: Closing the loop
Hi {FIRST-NAME},
I haven't heard back, so I'll stop here for now. If {LENDER} starts taking on new partners, I'd be glad to talk.
Thanks for your time.
`;
