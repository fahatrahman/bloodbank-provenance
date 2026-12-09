// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/lab/TestsPage.tsx
// Tests: the lab enters each donation's screening report in one go
// (5 infection tests + blood group). The database decides what happens:
//   every test negative -> the donation is CLEARED, its bags go to stock
//   any test positive   -> the donation is REJECTED, its bags are
//                          discarded and the donor is deferred for good
// Finished reports move to "Passed" or "Failed". Every result ever entered
// is kept (AUDIT_LAB_RESULTS): the report history shows old -> new.
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, fmt, useAction, useApi } from '../../lib/api';
import type { LabChange, LabTest, TestCase } from '../../lib/types';
import { pretty } from '../../lib/words';
import { StatusBadge } from '../../components/StatusBadge';
import { ChangesSection } from '../../components/ChangeList';
import { BLOOD_GROUPS, Button, Card, Empty, Field, PageHeader, QueryView, Tabs } from '../../components/ui';

type Tab = 'todo' | 'passed' | 'failed';
type Choice = Record<string, string>;   // test code -> NEGATIVE / POSITIVE / blood group

const resultText = (t: { result: string; result_value: string | null }) =>
  t.result === 'DONE' ? t.result_value ?? 'Done' : pretty(t.result);

function startChoice(tests: LabTest[]): Choice {
  return Object.fromEntries(tests.filter((t) => t.result !== 'PENDING').map((t) => [t.test_code, t.result === 'DONE' ? t.result_value ?? '' : t.result]));
}

/** What the database will do with this report, said before it is sent */
function Outcome({ tests, choice, bags }: { tests: LabTest[]; choice: Choice; bags: number }) {
  const positives = tests.filter((t) => choice[t.test_code] === 'POSITIVE').map((t) => t.test_code);
  const missing = tests.filter((t) => !choice[t.test_code]).length;
  if (positives.length > 0) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
        <b>Fails screening ({positives.join(', ')} positive).</b> The donation is rejected, {bags > 0 ? `its ${bags} bag${bags > 1 ? 's are' : ' is'} discarded automatically` : 'no bags will be made'},
        the donor is deferred for good, and bags from the donor’s earlier donations are quarantined for the admin.
      </div>
    );
  }
  if (missing > 0) {
    return <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">{missing} test{missing > 1 ? 's' : ''} not chosen yet. You can save what you have; the bags stay in quarantine until every test is in.</div>;
  }
  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
      <b>Passes screening.</b> {bags > 0 ? `The ${bags} bag${bags > 1 ? 's go' : ' goes'} into stock automatically.` : 'The bags will go to stock as soon as the blood is separated.'}
    </div>
  );
}

/** The report form: one row per test. In "correct" mode it shows the change and needs a reason. */
function ReportForm({ c, correcting, onDone }: { c: TestCase; correcting?: boolean; onDone?: () => void }) {
  const before = startChoice(c.tests);
  const [choice, setChoice] = useState<Choice>(before);
  const [reason, setReason] = useState('');
  const changed = c.tests.filter((t) => choice[t.test_code] && choice[t.test_code] !== before[t.test_code]);
  const needsReason = changed.some((t) => t.result !== 'PENDING');
  const save = useAction(() => api.post(`/lab/donations/${c.donation_id}/report`, {
    results: changed.map((t) => t.is_infectious === 'Y'
      ? { testCode: t.test_code, result: choice[t.test_code] }
      : { testCode: t.test_code, result: 'DONE', value: choice[t.test_code] }),
    reason: reason.trim() || undefined,
  }), 'Report saved');
  return (
    <form onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: () => onDone?.() }); }}>
      <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {c.tests.map((t) => {
          const v = choice[t.test_code];
          const was = before[t.test_code];
          const set = (x: string) => setChoice({ ...choice, [t.test_code]: x });
          return (
            <div key={t.test_code} className={`flex flex-wrap items-center gap-3 px-4 py-2.5 ${v && v !== was && was ? 'bg-amber-50' : ''}`}>
              <div className="w-56">
                <div className="text-sm font-medium">{t.test_name}</div>
                <div className="text-xs text-slate-400">{t.test_code}{t.tested_by && <> · last entered by {t.tested_by}</>}</div>
              </div>
              <div className="flex-1">
                {t.is_infectious === 'Y' ? (
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5" role="radiogroup" aria-label={t.test_name}>
                    {(['NEGATIVE', 'POSITIVE'] as const).map((r) => (
                      <button key={r} type="button" role="radio" aria-checked={v === r} onClick={() => set(r)}
                        className={`rounded-md px-3 py-1 text-sm font-medium ${v === r
                          ? r === 'NEGATIVE' ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'
                          : 'text-slate-500 hover:text-slate-800'}`}>{pretty(r)}</button>
                    ))}
                  </div>
                ) : (
                  <select className="input w-32 py-1" value={v ?? ''} onChange={(e) => set(e.target.value)} aria-label="Blood group">
                    <option value="">Choose…</option>
                    {BLOOD_GROUPS.map((g) => <option key={g}>{g}</option>)}
                  </select>
                )}
              </div>
              {was && v !== was && <div className="text-xs text-amber-800">was <b>{pretty(was)}</b> → now <b>{pretty(v)}</b></div>}
            </div>
          );
        })}
      </div>
      <div className="mt-4 space-y-3">
        <Outcome tests={c.tests} choice={choice} bags={c.bags} />
        {(correcting || needsReason) && (
          <Field label="Why are you changing a result? (required, kept in the audit trail)">
            <textarea className="input min-h-16" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={400}
              placeholder='For example: "Repeat test on a fresh sample"' />
          </Field>
        )}
        <div className="flex items-center justify-end gap-2">
          {onDone && correcting && <Button type="button" onClick={onDone}>Cancel</Button>}
          <Button type="submit" variant="primary" busy={save.isPending}
            disabled={changed.length === 0 || (needsReason && reason.trim().length < 3)}>
            {correcting ? 'Save correction' : 'Submit report'}
          </Button>
        </div>
      </div>
    </form>
  );
}

/** Every result ever entered for the donation: before and after */
function ReportHistory({ donationId }: { donationId: number }) {
  const q = useApi<LabChange[]>(`/lab/donations/${donationId}/report-history`);
  return (
    <QueryView q={q}>{(rows) => rows.length === 0 ? <Empty>No results entered yet.</Empty> : (
      <ol className="space-y-2">
        {rows.filter((r) => r.old_result !== null || r.new_result !== 'PENDING').map((r) => {
          const first = r.old_result === null || r.old_result === 'PENDING';
          return (
            <li key={r.lab_audit_id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
              <span className="w-36 shrink-0 text-xs text-slate-400">{fmt(r.changed_at)}</span>
              <span className="w-20 font-medium">{r.test_code}</span>
              {first
                ? <span>entered <b>{resultText({ result: r.new_result, result_value: r.new_value })}</b></span>
                : <span className="rounded bg-amber-50 px-1.5 text-amber-900">changed <s className="text-red-700">{resultText({ result: r.old_result!, result_value: r.old_value })}</s> → <b>{resultText({ result: r.new_result, result_value: r.new_value })}</b></span>}
              <span className="text-xs text-slate-500">by {r.who}{r.reason && <> · “{r.reason}”</>}</span>
            </li>
          );
        })}
      </ol>
    )}</QueryView>
  );
}

function CaseCard({ c, tab }: { c: TestCase; tab: Tab }) {
  const [view, setView] = useState<'none' | 'history' | 'correct'>('none');
  const tone = tab === 'passed' ? 'border-l-emerald-500' : tab === 'failed' ? 'border-l-red-500' : 'border-l-slate-300';
  return (
    <section className={`rounded-xl border border-l-4 border-slate-200 bg-white shadow-xs ${tone}`}>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slate-100 px-5 py-3">
        <span className="mono text-base font-semibold">{c.donation_code}</span>
        <StatusBadge status={c.status} />
        <span className="text-sm text-slate-700">{c.donor}</span>
        {c.donor_group && <span className="rounded bg-red-50 px-1.5 text-xs font-semibold text-red-700">registered as {c.donor_group}</span>}
        <span className="ml-auto text-xs text-slate-500">
          {c.collection_time && <>Collected {fmt(c.collection_time)} · </>}
          {c.bags > 0 ? `${c.bags} bag${c.bags > 1 ? 's' : ''}` : 'not separated yet'}
        </span>
      </header>
      <div className="px-5 py-4">
        {tab === 'todo' ? <ReportForm c={c} /> : (
          <>
            <div className="flex flex-wrap gap-2">
              {c.tests.map((t) => (
                <span key={t.test_code} className={`rounded-md border px-2.5 py-1 text-xs ${t.result === 'POSITIVE' ? 'border-red-200 bg-red-50 text-red-800' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
                  <b>{t.test_code}</b> {resultText(t)}
                </span>
              ))}
            </div>
            <p className="mt-2 text-sm text-slate-600">
              {tab === 'passed' ? 'Every test negative: the bags were cleared into stock.' : <>A test was positive: the bags were discarded and the donor is <StatusBadge status={c.eligibility_status} />.</>}
              {' '}Last result {fmt(c.last_tested)}.
              {c.corrections > 0 && <span className="ml-1 rounded bg-amber-100 px-1.5 text-xs font-medium text-amber-800">{c.corrections} correction{c.corrections > 1 ? 's' : ''}</span>}
            </p>
            <div className="mt-3 flex gap-2">
              <Button size="sm" onClick={() => setView(view === 'history' ? 'none' : 'history')}>{view === 'history' ? 'Hide report history' : 'Report history'}</Button>
              <Button size="sm" onClick={() => setView(view === 'correct' ? 'none' : 'correct')}>Correct a result</Button>
              <Link className="self-center text-xs font-medium text-red-700 hover:underline" to={`/trace/people?tab=donor&id=${c.donor_id}`}>Where did this donor’s blood go? →</Link>
            </div>
            {view === 'history' && <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/50 p-4"><ReportHistory donationId={c.donation_id} /></div>}
            {view === 'correct' && <div className="mt-4"><ReportForm c={c} correcting onDone={() => setView('history')} /></div>}
          </>
        )}
      </div>
    </section>
  );
}

const TAB_TEXT: Record<Tab, { title: string; empty: string }> = {
  todo: { title: 'To test', empty: 'No donation is waiting for test results.' },
  passed: { title: 'Passed', empty: 'No donation has passed yet.' },
  failed: { title: 'Failed', empty: 'No donation has failed.' },
};

export function TestsPage() {
  const [params, setParams] = useSearchParams();
  const tab = (['todo', 'passed', 'failed'].includes(params.get('tab') ?? '') ? params.get('tab') : 'todo') as Tab;
  const q = useApi<TestCase[]>(`/lab/tests?tab=${tab}`);
  return (
    <>
      <PageHeader title="Tests"
        subtitle="Enter each donation's screening report: 5 infection tests and the blood group. All negative clears the bags into stock; any positive rejects them and defers the donor. The database does this itself, and keeps every result ever entered."
        can={['enter a report', 'correct a result (with a reason)']}
        actions={<Tabs value={tab} onChange={(v) => setParams({ tab: v })} options={(Object.keys(TAB_TEXT) as Tab[]).map((t) => ({ value: t, label: TAB_TEXT[t].title }))} />} />
      <QueryView q={q}>{(rows) => rows.length === 0
        ? <Card><Empty>{TAB_TEXT[tab].empty}{tab === 'todo' && <> New donations appear here after <Link className="text-red-700 hover:underline" to="/lab/collections">collection</Link>.</>}</Empty></Card>
        : <div className="space-y-4">{rows.map((c) => <CaseCard key={c.donation_id} c={c} tab={tab} />)}</div>}
      </QueryView>
      <ChangesSection title="Changes to test results" hint="Every result entered or corrected, newest first. Click to open."
        kinds={[{ kind: 'tests', label: 'Test results' }]} />
    </>
  );
}
