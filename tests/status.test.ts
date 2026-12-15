import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAutoReply, isRegression, gmailLines } from '../lib/google/mapping.ts';

test('a submission status never moves backwards', () => {
  assert.equal(isRegression('In review', 'Submitted'), true);
  assert.equal(isRegression('Declined', 'Submitted'), true);
  assert.equal(isRegression('Approved', 'In review'), true);
  assert.equal(isRegression('Submitted', 'In review'), false);
  assert.equal(isRegression('In review', 'Declined'), false);
  assert.equal(isRegression('Approved', 'Declined'), false); // both final: a real lender answer may change it
});

test('automatic replies are recognised', () => {
  assert.equal(isAutoReply('Greenbox <noreply@greenbox.com>', 'Re: submission', ''), true);
  assert.equal(isAutoReply('ops@lender.com', 'Automatic reply: out of office', ''), true);
  assert.equal(isAutoReply('ops@lender.com', 'Re: ABC LLC', 'We have received your submission and will review it.'), true);
  assert.equal(isAutoReply('ops@lender.com', 'Re: ABC LLC', 'Declined: low revenue.'), false);
});

test('Gmail lines in a note are kept', () => {
  assert.deepEqual(gmailLines('sheet note\n12/13 — Mint declined (Gmail)'), ['12/13 — Mint declined (Gmail)']);
});
