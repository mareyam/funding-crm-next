import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyFill, audienceOf, FOOTER, isExact, openBrackets, personalize, SEQUENCES, SHARED, templateSteps, unfilled, WORKDAYS } from '../lib/nurture/templates.ts';
import { exactEmail, renderHtml, renderText } from '../lib/email/template.ts';

const TO = { name: 'Ana Ruiz', business: 'Ruiz [East] $& Co', lender: 'Kick' };
const ALL = Object.fromEntries(SHARED.map((f) => [f.key, `<${f.key}>`]));

test('9 sequences, 7 emails each, on workdays 1, 3, 5, 7, 9, 11 and 14', () => {
  assert.deepEqual(SEQUENCES.map((s) => s.key), ['offer', 'statements', 'stage_docs', 'stage_ona', 'stage_review', 'stage_accepted', 'stage_funded', 'renewal', 'lender_outreach']);
  for (const s of SEQUENCES) {
    assert.deepEqual(s.emails.map((e) => e.day), WORKDAYS, s.name);
    for (const e of s.emails) {
      assert.ok(e.subject && e.subject.length <= 200);
      assert.ok(e.body.startsWith('Hi {FIRST-NAME},\n\n'), `${s.name} day ${e.day}`);
      assert.doesNotMatch(e.body, /^Day \d+:|^Stop this sequence/m);
    }
  }
});

test('lists stay together, paragraphs are one blank line apart', () => {
  assert.equal(SEQUENCES[0].emails[5].body, "Hi {FIRST-NAME},\n\nI don't want to keep emailing if this isn't useful. Just reply with one word:\n\n* Yes: let's talk about the offer\n* Later: check back with me next month\n* No: close my file");
  assert.match(SEQUENCES[1].emails[2].body, /1\. Log in on a computer\n2\. Open your business checking account\n3\. Choose "Statements" or "Documents"\n4\. Download the last \[3\] months as PDFs\n5\. Upload/);
});

test('a folder workflow is 7 emails with the footer and the workdays between them', () => {
  for (const q of SEQUENCES) {
    const steps = templateSteps(q.key);
    assert.deepEqual(steps.map((s) => s.kind), Array.from({ length: 13 }, (_, i) => (i % 2 ? 'wait' : 'email')));
    let day = 1; const days = [1];
    for (const s of steps) if (s.kind === 'wait') { assert.ok(s.workdays); days.push(day += s.wait_minutes / 1440); }
    assert.deepEqual(days, WORKDAYS);
    for (const s of steps) if (s.kind === 'email') assert.ok(isExact(s.body) && s.body.endsWith(`\n\n${FOOTER}`));
  }
});

test('tags and brackets are filled in for each person; what is missing is reported', () => {
  const [day1] = templateSteps('offer');
  const x = personalize(day1.subject, day1.body, TO, ALL);
  assert.equal(x.subject, 'Your offer for Ruiz [East] $& Co');
  assert.ok(x.body.startsWith('Hi Ana,\n\nThanks for giving us the chance to review Ruiz [East] $& Co.'));
  assert.ok(x.body.endsWith('<Your name>\nAllstate Fund Pros | <Phone>\n<Business address> | <Unsubscribe link>'));
  assert.deepEqual(x.open, []);
  assert.deepEqual(personalize(day1.subject, day1.body, {}, {}).open, ['[Phone]', '[Your name]', '[Business address]', '[Unsubscribe link]']);
  const docs = templateSteps('stage_docs')[2];
  assert.deepEqual(personalize(docs.subject, docs.body, TO, { ...ALL, 'Missing months': '' }).open, ['[Missing months]']);
  const lender = templateSteps('lender_outreach')[0];
  assert.deepEqual(personalize(lender.subject, lender.body, { name: 'B' }, ALL).open, ['{LENDER}']);
  assert.deepEqual(personalize('Hi [x]', 'Free text [y]', {}, {}), { subject: 'Hi [x]', body: 'Free text [y]', open: [] });
  assert.equal(applyFill('[Phone] [constructor]', { Phone: '  ' }), '[Phone] [constructor]');
});

test('a sequence cannot be approved with an open bracket, except the ones that come from the deal', () => {
  for (const q of SEQUENCES) assert.equal(openBrackets(templateSteps(q.key), {}).length, 7, q.name);
  const left = SEQUENCES.map((q) => [q.key, openBrackets(templateSteps(q.key), ALL).flatMap((x) => x.open)] as const).filter(([, o]) => o.length);
  assert.deepEqual(left, [['stage_accepted', ['[Any other required item]']], ['renewal', ['[day/time]']], ['lender_outreach', ['[Option 1]', '[Option 2]']]]);
});

test('a template email goes out word for word, with real lists and links', () => {
  const body = 'Hi Ana,\n\nPick <one>:\n\n* A\n* B\n\n1. C\n2. D\n\nUpload here: https://x.test/a?b=1&c=2.\n\nPat\nAllstate Fund Pros | 1';
  const spec = exactEmail('S', body), html = renderHtml(spec);
  assert.equal(renderText(spec), body);
  assert.match(html, /<ul[^>]*><li>A<\/li><li>B<\/li><\/ul><ol[^>]*><li>C<\/li><li>D<\/li><\/ol>/);
  assert.match(html, /Pick &lt;one&gt;:/);
  assert.match(html, /<a href="https:\/\/x\.test\/a\?b=1&amp;c=2" [^>]*>https:\/\/x\.test\/a\?b=1&amp;c=2<\/a>\./);
  assert.doesNotMatch(html, /WHAT I NEED|Patrick/);
});

test('campaigns: lender outreach is for lenders, sequences that list missing papers are for deals', () => {
  const of = Object.fromEntries(SEQUENCES.map((s) => [s.key, audienceOf(s.key)]));
  assert.deepEqual(of, { offer: 'anyone', statements: 'anyone', stage_docs: 'deals', stage_ona: 'anyone', stage_review: 'anyone', stage_accepted: 'deals', stage_funded: 'anyone', renewal: 'anyone', lender_outreach: 'lenders' });
});
