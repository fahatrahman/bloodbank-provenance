// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/ProvenancePanel.tsx
// Provenance in one place, for one record (a request or a bag):
//   picker : which decision to look at (each crossmatch revision, screening, bag given)
//   Why    : the decision, its outcome and reason, and the facts it was made on
//            (DECISION_INPUTS, frozen by the database at that moment)
//   Where  : the chain of records it links, donor -> donation -> bag -> patient -> request,
//            and where the blood was at that moment
//   How    : the derivation (inputs -> rule -> result -> automatic follow-ups),
//            the revisions, and the record's full change history
//   In short: at the end of each tab, that tab's question answered in a sentence or two
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowRight, Droplet, FileText, GitBranch, Package, Snowflake, Thermometer, UserRound, Workflow } from 'lucide-react';
import { fmt } from '../lib/api';
import { cn } from '../lib/utils';
import { actionLabel, STEP_WORDS, statusWord } from '../lib/words';
import type { Decision } from '../lib/types';
import { Tabs } from './ui';

type Tab = 'why' | 'where' | 'how';

const TITLE: Record<Decision['decision'], string> = { CROSSMATCH: 'Crossmatch', SCREENING: 'Screening', ISSUE: 'Bag given' };
const OUTCOME: Record<string, string> = {
  COMPATIBLE: 'Passed', INCOMPATIBLE: 'Failed', PASSED: 'Passed', FAILED: 'Failed', GIVEN: 'Given',
};
const GOOD = new Set(['COMPATIBLE', 'PASSED', 'GIVEN']);
const WORD: Record<string, string> = {
  IN_STOCK: 'In stock', RESERVED: 'Kept', ISSUED: 'Sent to ward', PASSED: 'Passed', FAILED: 'Failed', TESTING: 'Testing',
  RBC: 'Red cells', PLASMA: 'Plasma', PLATELETS: 'Platelets', NEGATIVE: 'neg', POSITIVE: 'POS',
  COMPATIBLE: 'Passed', INCOMPATIBLE: 'Failed', ROUTINE: 'Routine', URGENT: 'Urgent', EMERGENCY: 'Emergency',
};
const w = (v: unknown) => (v === null || v === undefined || v === '' ? '-' : WORD[String(v)] ?? String(v));
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/** a crossmatch is replaced when a later revision exists for the same bag and request */
const replacedIn = (all: Decision[]) => (d: Decision) => d.decision === 'CROSSMATCH' && all.some((o) =>
  o.decision === 'CROSSMATCH' && o.bag_id === d.bag_id && o.request_id === d.request_id && o.revision_no > d.revision_no);

/** "Crossmatch · DN1011-RBC · Revision 2: Failed (in force)" */
function optionLabel(d: Decision, old: boolean) {
  const what = d.decision === 'SCREENING' ? s(d.inputs.donation) : s(d.inputs.bag);
  return `${TITLE[d.decision]} · ${what}${d.decision === 'CROSSMATCH' ? ` · Revision ${d.revision_no}` : ''}: ${OUTCOME[d.outcome] ?? d.outcome}${old ? ' (replaced)' : ' (in force)'}`;
}

/** The rule the database applied, in one sentence */
function rule(d: Decision): string {
  const i = d.inputs;
  switch (`${d.decision}:${d.outcome}`) {
    case 'SCREENING:PASSED': return 'All 5 infection tests negative, so the database passed the donation and moved its bags to stock (TRG_DONATION_FLOW).';
    case 'SCREENING:FAILED': return 'A test was positive (or the lab failed it), so the database failed the donation, withdrew its bags and deferred the donor (TRG_DONATION_FLOW).';
    case 'CROSSMATCH:COMPATIBLE': return `${w(i.bag_group)} bag with ${w(i.patient_group)} patient: the groups suit and the lab's crossmatch passed, so the bag is kept for this patient (TRG_CROSSMATCH_RESERVE).`;
    case 'CROSSMATCH:INCOMPATIBLE': return i.replaces_result
      ? 'Corrected to failed: the earlier pass is replaced, and the bag goes back to stock (PKG_CASCADE.UNRESERVE_BAG).'
      : 'The crossmatch failed: this bag is not used for this patient and stays in stock for others.';
    case 'ISSUE:GIVEN': return 'Blood can be given only when the crossmatch in force for this bag and patient passed; giving it marks the bag given and closes the request when every bag is given (TRG_TRANSFUSION_GIVEN).';
    default: return 'Decided by the database rules for this step.';
  }
}

/** facts the decision was made on, by kind */
function facts(d: Decision): [string, string][] {
  const i = d.inputs;
  if (d.decision === 'SCREENING') {
    const h = (i.health_check ?? {}) as Record<string, unknown>;
    return [['Donation', w(i.donation)], ['Donor', w(i.donor)], ['Hb', `${w(h.hemoglobin)} g/dL`],
      ['BP', w(h.bp)], ['Pulse', w(h.pulse)], ['Temp', `${w(h.temperature_c)} °C`]];
  }
  const rows: [string, string][] = [
    ['Bag group', w(i.bag_group)], ['Patient group', w(i.patient_group)], ['Bag was', w(i.bag_status)],
    ['Use by', w(i.use_by)], ['Donation', `${w(i.donation)} · ${w(i.donation_status)}`],
  ];
  if (d.decision === 'CROSSMATCH') rows.push(['Need', `${w(i.needs)} · ${w(i.urgency)}`]);
  if (d.decision === 'ISSUE') rows.push(['Cleared by', w(i.crossmatch)]);
  return rows;
}

function Pill({ outcome, struck }: { outcome: string; struck?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold',
      GOOD.has(outcome) ? 'bg-emerald-600/10 text-emerald-700' : 'bg-red-600/10 text-red-700', struck && 'line-through')}>
      <span className={cn('size-1.5 rounded-full', GOOD.has(outcome) ? 'bg-emerald-600' : 'bg-red-600')} />
      {OUTCOME[outcome] ?? outcome}
    </span>
  );
}

/** a white box with a small titled header, used inside each tab */
function Box({ title, icon: Icon, children, className, aside }: { title: string; icon: typeof FileText; children: ReactNode; className?: string; aside?: ReactNode }) {
  return (
    <div className={cn('overflow-hidden rounded-xl border border-slate-200 bg-white', className)}>
      <div className="flex items-center gap-2 border-b border-slate-100 px-3.5 py-2">
        <Icon className="size-3.5 text-red-600" />
        <h4 className="text-xs font-semibold tracking-wide text-slate-600 uppercase">{title}</h4>
        {aside && <span className="ml-auto">{aside}</span>}
      </div>
      <div className="p-3.5">{children}</div>
    </div>
  );
}

function Tests({ tests }: { tests: Record<string, unknown> }) {
  return (
    <div className="flex flex-wrap gap-1">
      {Object.entries(tests).map(([k, v]) => (
        <span key={k} className={cn('rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1',
          v === 'POSITIVE' ? 'bg-red-50 text-red-700 ring-red-200' : v ? 'bg-slate-50 text-slate-600 ring-slate-200' : 'bg-slate-50 text-slate-400 ring-slate-200')}>
          {k} {k === 'Group' ? w(v) : v ? w(v) : '…'}
        </span>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ Why
function Why({ d, old, action }: { d: Decision; old: boolean; action?: ReactNode }) {
  const i = d.inputs;
  const tests = i.tests as Record<string, unknown> | undefined;
  const subject = d.decision === 'SCREENING' ? `donation ${s(i.donation)}` : `bag ${s(i.bag)}`;
  return (
    <div className="grid gap-3 lg:grid-cols-5">
      <Box title="Decision" icon={FileText} className="lg:col-span-2" aside={action}>
        <div className="flex flex-wrap items-center gap-2">
          <Pill outcome={d.outcome} struck={old} />
          {d.decision === 'CROSSMATCH' && <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">Revision {d.revision_no}</span>}
          {old && <span className="rounded-md bg-slate-200 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">Replaced</span>}
        </div>
        <p className="mt-2 text-sm text-slate-800">
          {TITLE[d.decision]} of <b>{subject}</b>{d.decision !== 'SCREENING' && i.patient ? <> for <b>{s(i.patient)}</b></> : null}
        </p>
        {i.replaces_result ? <p className="mt-1 text-xs text-slate-500">Replaces revision {d.revision_no - 1}: {w(i.replaces_result)}</p> : null}
        {d.reason && <p className="mt-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 italic ring-1 ring-slate-200">“{d.reason}”</p>}
        <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
          <div><dt className="text-slate-500">By</dt><dd className="font-medium text-slate-800">{d.who}</dd></div>
          <div><dt className="text-slate-500">When</dt><dd className="font-medium text-slate-800">{fmt(d.captured_at)}</dd></div>
        </dl>
      </Box>
      <Box title="Based on (frozen at that moment)" icon={Snowflake} className="lg:col-span-3">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
          {facts(d).map(([k, v]) => (
            <div key={k}><dt className="text-slate-500">{k}</dt><dd className="font-medium text-slate-800">{v}</dd></div>
          ))}
        </dl>
        {tests && <div className="mt-3"><div className="mb-1 text-xs text-slate-500">Tests at that moment</div><Tests tests={tests} /></div>}
        <p className="mt-3 flex items-center gap-1 text-[11px] text-slate-400"><Snowflake className="size-3" />Copied by the database when decided; later changes never touch it</p>
      </Box>
    </div>
  );
}

// ------------------------------------------------------------------ Where
function Where({ d, extra }: { d: Decision; extra?: ReactNode }) {
  const i = d.inputs;
  const chain: { label: string; value: string; to?: string; icon: typeof FileText }[] = [
    { label: 'Donor', value: s(i.donor), to: d.donor_id ? `/donors/${d.donor_id}` : undefined, icon: UserRound },
    { label: 'Donation', value: s(i.donation), to: d.donor_id ? `/donors/${d.donor_id}` : undefined, icon: Droplet },
  ];
  if (d.decision !== 'SCREENING') {
    chain.push({ label: 'Bag', value: s(i.bag), to: d.bag_id ? `/bags/${d.bag_id}` : undefined, icon: Package });
    chain.push({ label: 'Patient', value: s(i.patient), to: d.patient_id ? `/patients/${d.patient_id}` : undefined, icon: UserRound });
    chain.push({ label: 'Request', value: `#${d.request_id}`, to: `/requests/${d.request_id}`, icon: FileText });
  }
  return (
    <div className="space-y-3">
      <ol className="flex flex-wrap items-stretch gap-1.5">
        {chain.map((c, n) => (
          <li key={c.label} className="flex items-center gap-1.5">
            {n > 0 && <ArrowRight className="size-3.5 shrink-0 text-slate-300" />}
            {(() => {
              const body = <>
                <span className="flex items-center gap-1 text-[11px] text-slate-500"><c.icon className="size-3" />{c.label}</span>
                <span className="text-sm font-semibold text-slate-800">{c.value || '-'}</span>
              </>;
              return c.to
                ? <Link to={c.to} className="flex flex-col rounded-lg border border-slate-200 bg-white px-3 py-1.5 transition hover:border-red-300 hover:bg-red-50/40">{body}</Link>
                : <span className="flex flex-col rounded-lg border border-slate-200 bg-white px-3 py-1.5">{body}</span>;
            })()}
          </li>
        ))}
      </ol>
      <div className="grid gap-3 md:grid-cols-2">
        <Box title="Where the blood was" icon={Thermometer}>
          <dl className="grid grid-cols-2 gap-2 text-xs">
            {d.decision === 'SCREENING' ? <>
              <div><dt className="text-slate-500">Place</dt><dd className="font-medium text-slate-800">Lab, being tested</dd></div>
              <div><dt className="text-slate-500">Donor</dt><dd className="font-medium text-slate-800">{w(i.donor)}</dd></div>
            </> : <>
              <div><dt className="text-slate-500">Fridge</dt><dd className="font-medium text-slate-800">{i.fridge ? `${w(i.fridge)} · ${w(i.fridge_temp_c)} °C` : '-'}</dd></div>
              <div><dt className="text-slate-500">State</dt><dd className="font-medium text-slate-800">{w(i.bag_status)}</dd></div>
              {i.hospital_no ? <div><dt className="text-slate-500">Hospital no</dt><dd className="font-mono font-medium text-slate-800">{w(i.hospital_no)}</dd></div> : null}
              {i.ward ? <div><dt className="text-slate-500">Ward</dt><dd className="font-medium text-slate-800">{w(i.ward)}</dd></div> : null}
            </>}
          </dl>
        </Box>
        <Box title="Recorded in" icon={GitBranch}>
          <ul className="space-y-1 text-xs text-slate-700">
            <li><span className="font-mono text-slate-500">DECISION_INPUTS</span> · the facts above, as JSON</li>
            <li><span className="font-mono text-slate-500">CHANGE_CONTEXT</span> · {actionLabel(d.action_name)}, by {d.who}</li>
            <li><span className="font-mono text-slate-500">STATUS_HISTORY</span> · {d.effects.length} state change{d.effects.length === 1 ? '' : 's'}</li>
            <li><span className="font-mono text-slate-500">AUDIT_LOG</span> · rows before and after, hash-chained</li>
          </ul>
        </Box>
      </div>
      {extra}
    </div>
  );
}

// ------------------------------------------------------------------ How
function How({ d, all, history, onPick }: { d: Decision; all: Decision[]; history?: ReactNode; onPick: (id: number) => void }) {
  // every revision of this crossmatch, oldest first
  const revisions = d.decision === 'CROSSMATCH'
    ? all.filter((o) => o.decision === 'CROSSMATCH' && o.bag_id === d.bag_id && o.request_id === d.request_id) : [];
  const steps: { title: string; body: ReactNode }[] = [
    { title: 'Inputs frozen', body: <>{d.is_automatic === 'Y' && d.cause_action ? <>After <b>{actionLabel(d.cause_action)}</b>, </> : null}{d.who} · {fmt(d.captured_at)}: the facts in <i>Why</i> were copied into DECISION_INPUTS</> },
    { title: 'Rule applied', body: rule(d) },
    { title: 'Result', body: <span className="flex flex-wrap items-center gap-2"><Pill outcome={d.outcome} />{d.decision === 'CROSSMATCH' && <span className="text-slate-500">revision {d.revision_no}</span>}</span> },
  ];
  if (d.effects.length) {
    steps.push({ title: 'Database follow-ups', body: (
      <ul className="space-y-1">
        {d.effects.map((e, n) => (
          <li key={n} className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[11px] text-slate-500">{e.label}</span>
            {e.from_status && <><span className="text-slate-400">{statusWord(e.from_status)}</span><ArrowRight className="size-3 text-slate-300" /></>}
            <span className="font-medium text-slate-800">{STEP_WORDS[e.to_status] ?? statusWord(e.to_status)}</span>
            {e.is_automatic === 'Y' && <span className="rounded bg-slate-100 px-1 text-[10px] font-semibold text-slate-500">auto</span>}
          </li>
        ))}
      </ul>
    ) });
  }
  return (
    <div className="space-y-3">
      <div className={cn('grid gap-3', revisions.length > 1 && 'lg:grid-cols-5')}>
        <Box title="Derivation" icon={Workflow} className={revisions.length > 1 ? 'lg:col-span-3' : ''}>
          <ol className="space-y-3">
            {steps.map((st, n) => (
              <li key={st.title} className="flex gap-3">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-red-50 text-xs font-semibold text-red-700 ring-1 ring-red-100">{n + 1}</span>
                <div className="min-w-0 text-xs text-slate-600">
                  <div className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">{st.title}</div>
                  <div className="mt-0.5 text-slate-700">{st.body}</div>
                </div>
              </li>
            ))}
          </ol>
        </Box>
        {revisions.length > 1 && (
          <Box title="Revisions" icon={GitBranch} className="lg:col-span-2">
            <ol className="relative space-y-2.5 border-l border-slate-200 pl-4">
              {revisions.map((r) => (
                <li key={r.input_id} className="relative">
                  <span className={cn('absolute top-1.5 -left-[21px] size-2.5 rounded-full ring-2 ring-white', r.input_id === d.input_id ? 'bg-red-600' : 'bg-slate-300')} />
                  <button onClick={() => onPick(r.input_id)} className="text-left">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-slate-800">Revision {r.revision_no}</span>
                      <Pill outcome={r.outcome} struck={r.revision_no < revisions[revisions.length - 1].revision_no} />
                    </div>
                    <div className="text-[11px] text-slate-500">{r.who} · {fmt(r.captured_at)}</div>
                    {r.revision_no > 1 && r.reason && <div className="text-[11px] text-slate-600 italic">“{r.reason}”</div>}
                  </button>
                </li>
              ))}
            </ol>
          </Box>
        )}
      </div>
      {history}
    </div>
  );
}

// ------------------------------------------------------------------ In short
/** The three provenance questions, each answered in a sentence or two from the decision itself */
function answers(d: Decision, old: boolean, all: Decision[]): Record<Tab, string> {
  const i = d.inputs;
  const tests = (i.tests ?? {}) as Record<string, unknown>;
  const positive = Object.entries(tests).filter(([, v]) => v === 'POSITIVE').map(([k]) => k);
  const bag = s(i.bag), patient = s(i.patient), donation = s(i.donation), donor = s(i.donor);
  const later = old ? all.find((o) => o.decision === 'CROSSMATCH' && o.bag_id === d.bag_id && o.request_id === d.request_id && o.revision_no === d.revision_no + 1) : undefined;
  const replacedNote = later ? ` It was later replaced by revision ${later.revision_no} (${OUTCOME[later.outcome] ?? later.outcome}) by ${later.who}${later.reason ? `: “${later.reason}”` : ''}.` : '';

  let why: string;
  switch (`${d.decision}:${d.outcome}`) {
    case 'SCREENING:PASSED':
      why = `Donation ${donation} from ${donor} passed because all its infection tests were negative${i.tests && 'Group' in tests ? ` and its group was found to be ${w(tests.Group)}` : ''}, so its bags were safe to store.`;
      break;
    case 'SCREENING:FAILED':
      why = positive.length
        ? `Donation ${donation} from ${donor} failed because ${positive.join(', ')} came back positive, so none of its blood may be used.`
        : `Donation ${donation} from ${donor} was failed by the lab${d.reason ? `: “${d.reason}”` : ''}, so none of its blood may be used.`;
      break;
    case 'CROSSMATCH:COMPATIBLE':
      why = `Bag ${bag} (${w(i.bag_group)}) was passed for ${patient} (${w(i.patient_group)}) because the blood groups suit each other and the lab's crossmatch showed no reaction.`;
      break;
    case 'CROSSMATCH:INCOMPATIBLE':
      why = i.replaces_result
        ? `The earlier pass of bag ${bag} for ${patient} was corrected to failed${d.reason ? ` because “${d.reason}”` : ''}, so the bag must not be given to this patient.`
        : `Bag ${bag} failed the crossmatch with ${patient}'s sample, so it is not used for this patient.`;
      break;
    case 'ISSUE:GIVEN':
      why = `Bag ${bag} was given to ${patient} because the crossmatch in force for this bag and patient had passed (${s(i.crossmatch).replace(/^COMPATIBLE/, 'passed').replace(/^INCOMPATIBLE/, 'failed')}).`;
      break;
    default:
      why = `${TITLE[d.decision]} decided by the database rules.`;
  }
  why += replacedNote;

  const where = d.decision === 'SCREENING'
    ? `The blood came from donor ${donor} as donation ${donation} and was in the lab being tested; the decision is stored in DECISION_INPUTS and CHANGE_CONTEXT.`
    : `Donor ${donor} → donation ${donation} → bag ${bag}, which was ${i.fridge ? `in ${w(i.fridge)} at ${w(i.fridge_temp_c)} °C` : w(i.bag_status).toLowerCase()} → ${patient}${i.ward ? ` (ward ${w(i.ward)})` : ''}, request #${d.request_id}.`;

  const trigger = /\(([A-Z_.]+)\)\.$/.exec(rule(d))?.[1];
  // this record's own changes first (one action may also move other bags, e.g. every bag of a request)
  const own = (e: Decision['effects'][number]) => e.label === bag || e.label === donation || e.label === `Request #${d.request_id}`;
  const ordered = [...d.effects.filter(own), ...d.effects.filter((e) => !own(e))];
  const moves = ordered.slice(0, 3).map((e) => `${e.label} from ${e.from_status ? statusWord(e.from_status).toLowerCase() : 'new'} to ${statusWord(e.to_status).toLowerCase()}`);
  const how = (d.is_automatic === 'Y' && d.cause_action
      ? `The database decided this by itself on ${fmt(d.captured_at)}, right after ${d.who}'s “${actionLabel(d.cause_action)}”. `
      : `${d.who} recorded “${actionLabel(d.action_name)}” on ${fmt(d.captured_at)}. `)
    + `${d.is_automatic === 'Y' && d.cause_action ? 'It' : 'The database'} froze the facts the decision was based on, applied its rule${trigger ? ` (${trigger})` : ''}`
    + (moves.length ? `, and then changed ${moves.join('; ')}${d.effects.length > 3 ? `, plus ${d.effects.length - 3} more change${d.effects.length > 4 ? 's' : ''} in the same action` : ''}.` : '.');
  return { why, where, how };
}

/** The answer to the open tab's question, at the end of that tab */
function InShort({ d, old, all, tab }: { d: Decision; old: boolean; all: Decision[]; tab: Tab }) {
  const QUESTION: Record<Tab, string> = { why: 'Why was this decided?', where: 'Where did the blood come from and go?', how: 'How was it decided?' };
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-red-100 bg-gradient-to-r from-red-50/80 via-white to-white">
      <div className="border-b border-red-100 px-3.5 py-2 text-xs font-semibold tracking-wide text-red-700 uppercase">In short · {QUESTION[tab]}</div>
      <p className="px-3.5 py-2.5 text-sm text-slate-700">{answers(d, old, all)[tab]}</p>
    </div>
  );
}

// ------------------------------------------------------------------ panel
export function ProvenancePanel({ decisions, history, whereExtra, action, empty = 'No decision yet.' }: {
  decisions: Decision[];
  /** the record's change history, shown under How */
  history?: ReactNode;
  /** more for the Where tab (e.g. every patient a bag was crossmatched for) */
  whereExtra?: ReactNode;
  /** a control for the decision in force (e.g. Correct) */
  action?: (d: Decision) => ReactNode;
  empty?: string;
}) {
  const replaced = replacedIn(decisions);
  const [tab, setTab] = useState<Tab>('why');
  const [picked, setPicked] = useState<number | null>(null);
  // default: the newest decision
  const d = decisions.find((x) => x.input_id === picked) ?? decisions[decisions.length - 1];
  const old = d ? replaced(d) : false;
  return (
    <section className="mb-8 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-5 py-3.5">
        <span className="flex size-8 items-center justify-center rounded-lg bg-red-600 text-white shadow-sm shadow-red-900/30"><GitBranch className="size-4" /></span>
        <h2 className="text-base font-semibold">Provenance</h2>
        {decisions.length > 0 && (
          <label className="ml-auto flex items-center gap-2 text-xs text-slate-500">
            Decision
            <select className="input !w-auto !py-1.5 text-sm" value={d.input_id} onChange={(e) => setPicked(Number(e.target.value))}>
              {decisions.map((x) => <option key={x.input_id} value={x.input_id}>{optionLabel(x, replaced(x))}</option>)}
            </select>
          </label>
        )}
      </header>
      <div className="border-b border-slate-100 bg-slate-50/60 px-5 py-2.5">
        <Tabs value={tab} onChange={setTab} options={[
          { value: 'why', label: 'Why · Decision' },
          { value: 'where', label: 'Where · Evidence' },
          { value: 'how', label: 'How · Steps & history' },
        ]} />
      </div>
      <div className="bg-slate-50/60 p-4">
        {!d ? (
          tab === 'how' && history ? history : <p className="px-1 py-6 text-center text-sm text-slate-500">{empty}{history ? ' The history is under How.' : ''}</p>
        ) : tab === 'why' ? <Why d={d} old={old} action={!old ? action?.(d) : undefined} />
          : tab === 'where' ? <Where d={d} extra={whereExtra} />
          : <How d={d} all={decisions} history={history} onPick={setPicked} />}
        {d && <InShort d={d} old={old} all={decisions} tab={tab} />}
      </div>
    </section>
  );
}
