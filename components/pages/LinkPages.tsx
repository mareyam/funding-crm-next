'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { useCrm } from '@/lib/crm/store';
import { Loading, Options, PageHead, StBadge, dealHref } from '@/components/crm/ui';
import * as C from '@/lib/crm/calc';

// The original's three detail pages reached by link: merchant upload (up-<deal>), lender decision
// (lend-<deal>-<submission>) and the Intake document review (doc-<intake item>). File pickers and forms keep
// the original data attributes and form ids (lendform, docform), so uploading and saving run the original code.
const NotFound = ({ crumb, title, sub }: { crumb?: React.ReactNode; title: string; sub: string }) => (
  <main className="view"><PageHead crumb={crumb} title={title} sub={sub} /></main>
);
const Field = ({ name, label, val, type = 'text', wide, ...rest }: { name: string; label: string; val: any; type?: string; wide?: boolean; [k: string]: any }) => (
  <label className={wide ? 'w' : ''}>{label}<input name={name} type={type} defaultValue={val ?? ''} {...rest} /></label>
);
const Select = ({ name, label, items, val, wide }: { name: string; label: string; items: (string | [string, string])[]; val: string; wide?: boolean }) => (
  <label className={wide ? 'w' : ''}>{label}<select name={name} defaultValue={val}><Options items={items} /></select></label>
);
const Text = ({ name, label, val }: { name: string; label: string; val: string }) => (
  <label className="w">{label}<textarea name={name} defaultValue={val} /></label>
);

export function UploadLinkPage({ id }: { id: string }) {
  const crm = useCrm();
  if (!crm) return <Loading />;
  const S = crm.S as any, d = crm.h.deal(id) as any;
  if (!d) return <NotFound title="Link not found" sub="This upload link does not match a deal." />;
  const need0 = C.need(S, d), got = need0.filter((k) => d.docs[k]).length, DOCS = crm.c.DOCS;
  return (
    <main className="view">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div className="brand" style={{ padding: 0 }}><div className="logo">{S.settings.company[0] || 'F'}</div><div><b>{S.settings.company}</b><small>Secure document upload</small></div></div>
        <Link className="btn pri" href={dealHref(d.id)} style={{ fontWeight: 700 }}>← Back to deal {d.id}</Link>
      </div>
      <div className="alert acc"><div><b>Merchant view (preview).</b> This is what your merchant sees on the upload page. Files added here go straight into the deal&apos;s Documents tab and are read by the AI. <Link href={dealHref(d.id)}>Back to the deal</Link></div></div>
      <div className="pub"><div className="card">
        <h1 style={{ marginBottom: 6 }}>Hi {crm.h.first(d.contact.name)}, upload your documents</h1>
        <p className="mute" style={{ marginTop: 0 }}>For {d.business} · {crm.h.money(d.amount)} request. {got} of {need0.length} received.</p>
        <div className="prog" style={{ marginBottom: 12 }}><i style={{ width: got / need0.length * 100 + '%' }} /></div>
        <div className="list">{need0.map((k) => (
          <div key={k} style={{ alignItems: 'center' }}>
            <span className={'check' + (d.docs[k] ? ' on' : '')} aria-hidden="true">{d.docs[k] ? '✓' : ''}</span>
            <div style={{ flex: 1 }}><div className="t1">{DOCS[k]}</div><div className="t2">{d.files[k] ? d.files[k] : d.docs[k] ? 'Received' : 'Needed'}</div></div>
            <label className={'btn sm' + (d.docs[k] ? '' : ' pri')}>{d.docs[k] ? 'Replace' : 'Upload'}<input type="file" hidden data-upk={k} data-id={d.id} /></label>
          </div>
        ))}</div>
        <p className="note">Questions? Call {crm.h.user(d.owner).name} at {crm.ui.defNumber()}.</p>
      </div></div>
    </main>
  );
}

export function LenderLinkPage({ arg }: { arg: string }) {
  const crm = useCrm();
  if (!crm) return <Loading />;
  const S = crm.S as any, m = String(arg).match(/^(D-\d+)-(.+)$/), d = m && (crm.h.deal(m[1]) as any), s = d && d.subs.find((x: any) => x.id === m![2]);
  if (!s) return <NotFound title="Link not found" sub="This lender link does not match a submission." />;
  const l = crm.h.lender(s.lender), f = d.fin, money = crm.h.money, DOCS = crm.c.DOCS, mca = d.product === 'MCA';
  return (
    <main className="view">
      <div className="alert acc"><div><b>Lender view.</b> This is what {l.name} would see. It only works on this computer until Allstate Fund Pros CRM is hosted online. <Link href={dealHref(d.id)}>Back to the deal</Link></div></div>
      <div className="pub">
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="t2">Submission from {S.settings.company} · {C.fdate(s.date)}</div>
          <h1 style={{ margin: '4px 0 10px' }}>{d.business}</h1>
          <dl className="kv">
            <dt>Request</dt><dd>{money(d.amount)} · {d.product} · {d.use}</dd>
            <dt>Industry</dt><dd>{d.industry}, {d.city}, {d.state}</dd>
            <dt>Monthly revenue</dt><dd>{money(f.revenue)}</dd>
            <dt>Avg. daily balance</dt><dd>{money(f.adb)}</dd>
            <dt>FICO</dt><dd>{f.fico}</dd>
            <dt>Time in business</dt><dd>{Math.floor(f.tib / 12)} yr {f.tib % 12} mo</dd>
            <dt>Open positions</dt><dd>{f.positions}</dd>
            <dt>NSF / month</dt><dd>{f.nsf}</dd>
            <dt>Documents</dt><dd>{C.need(S, d).filter((k) => d.docs[k]).map((k) => DOCS[k]).join(', ') || 'None yet'}</dd>
            <dt>Current status</dt><dd><StBadge s={s.status} /></dd>
          </dl>
        </div>
        <div className="card"><h2 style={{ marginBottom: 12 }}>Your decision</h2>
          <form id="lendform" data-id={d.id} data-s={s.id} className="fg">
            <Select name="decision" label="Decision" items={['Approved', 'Declined', 'In review']} val={s.status === 'Submitted' ? 'Approved' : s.status} />
            <Field name="amount" label="Offer amount ($)" val={d.amount} type="number" min="0" />
            <Field name="factor" label="Factor rate" val={mca ? 1.3 : 1.12} type="number" step="0.001" min="1" />
            <Field name="term" label="Term (months)" val={mca ? 9 : 24} type="number" step="any" min="0.5" />
            <Select name="freq" label="Payment frequency" items={['Daily', 'Weekly', 'Monthly']} val={mca ? 'Daily' : 'Monthly'} />
            <Field name="points" label="Broker points (%)" val={l.points} type="number" step="0.25" min="0" />
            <Text name="note" label="Note to the broker" val={s.note || ''} />
            <div style={{ gridColumn: '1/-1' }}><button className="btn pri">Send decision</button></div>
          </form>
          <p className="note">Approved creates an offer on the deal. Declined or In review only updates the status.</p>
        </div>
      </div>
    </main>
  );
}

export function DocReviewPage({ id }: { id: string }) {
  const crm = useCrm();
  if (!crm) return <Loading />;
  const S = crm.S as any, intake = <Link href="/intake">Intake</Link>;
  const i = S.intake.find((x: any) => x.id === id);
  if (!i) return <NotFound crumb={intake} title="Item not found" sub="" />;
  const b = crm.ui.blob(i.id), dk = i.docKey || '', d = crm.h.deal(i.deal) as any, bank = !dk || dk.startsWith('bs');
  const prev = b ? (b.type.startsWith('image/')
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={b.url} alt={i.files[0]} style={{ maxWidth: '100%', borderRadius: 10 }} />
    : <iframe src={b.url} title={i.files[0]} style={{ width: '100%', height: 560, border: 0, borderRadius: 10, background: '#fff' }} />)
    : (
      <div className="empty" style={{ border: '2px dashed var(--line)', borderRadius: 12, minHeight: 300, display: 'grid', placeItems: 'center' }}><div>
        <b>{i.files.join(', ')}</b>
        <div className="t2" style={{ marginTop: 6 }}>{i.body ? <>{i.body}<br /></> : null}The file was received by email, so only its name is saved here. Upload the file to view it.</div>
        <label className="btn pri" style={{ marginTop: 12 }}>Upload file<input type="file" hidden accept=".pdf,image/*" data-docup={i.id} /></label>
      </div></div>
    );
  return (
    <main className="view">
      <PageHead crumb={intake} title={'Review: ' + i.subject} sub={'From ' + i.from + ' · ' + crm.h.ago(i.received)} />
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card">{prev}{b ? <div className="row" style={{ marginTop: 10 }}><label className="btn sm">Replace file<input type="file" hidden accept=".pdf,image/*" data-docup={i.id} /></label></div> : null}</div>
        <div className="card"><h2 style={{ marginBottom: 12 }}>File it and capture the numbers</h2>
          <form id="docform" key={i.id + dk + i.deal} data-id={i.id} className="fg">
            <Select name="deal" label="Deal" wide val={i.deal} items={S.deals.filter((x: any) => C.isOpen(S, x) || x.id === i.deal).map((x: any) => [x.id, x.business + ' (' + x.id + ')'] as [string, string])} />
            <Select name="docKey" label="Document type" wide val={dk} items={[['', 'Not a checklist item'], ...Object.entries(crm.c.DOCS)] as [string, string][]} />
            {bank ? <>
              <Field name="deposits_total" label="Total deposits this month ($)" val={d ? d.fin.revenue : ''} type="number" min="0" />
              <Field name="deposits" label="Number of deposits" val={d ? d.fin.deposits : ''} type="number" min="0" />
              <Field name="adb" label="Average daily balance ($)" val={d ? d.fin.adb : ''} type="number" min="0" />
              <Field name="nsf" label="NSF / negative days" val={d ? d.fin.nsf : ''} type="number" min="0" />
            </> : null}
            {dk === 'app' ? <>
              <Field name="fico" label="FICO on application" val={d ? d.fin.fico : ''} type="number" />
              <Field name="tib" label="Months in business" val={d ? d.fin.tib : ''} type="number" />
            </> : null}
            <Text name="note" label="Note" val={i.note || ''} />
            <div style={{ gridColumn: '1/-1' }} className="row"><button className="btn pri">Save and file</button><button type="button" className="btn" data-act="in-exc" data-id={i.id}>Mark exception</button></div>
          </form>
          <p className="note">Bank statement numbers you enter here update the deal&apos;s underwriting and mark it confirmed.</p>
        </div>
      </div>
    </main>
  );
}
