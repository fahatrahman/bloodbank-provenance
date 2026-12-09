// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/auth/LoginPage.tsx
// Sign-in. Every attempt, failed or not, is recorded (CHANGE_CONTEXT: SIGN_IN / SIGN_IN_FAILED).
// Left: a drawn blood bag and the Donor -> Lab -> Patient path (a glow runs along it).
// Right: the sign-in card; the demo cards pick an account (front desk and lab
// have several staff: a dropdown of the active ones; the admin is one person).
import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { FlaskConical, HeartHandshake, KeyRound, Lock, LogIn, ShieldCheck, UserRound, type LucideIcon } from 'lucide-react';
import { ROLE_HOME, useAuth } from '../../lib/auth';
import { useApi } from '../../lib/api';
import { Button } from '../../components/ui';
import { cn } from '../../lib/utils';

interface Account { username: string; full_name: string; staff_role: 'FRONT_DESK' | 'LAB_OFFICER' | 'ADMIN' }

// each role card has its own colour: the icon chip, the small text, the picked ring
const ROLES: { role: Account['staff_role']; label: string; icon: LucideIcon; tone: { chip: string; text: string; on: string } }[] = [
  { role: 'FRONT_DESK', label: 'Front desk', icon: UserRound,
    tone: { chip: 'bg-gradient-to-br from-rose-500 to-red-600', text: 'text-rose-600', on: 'border-rose-400 ring-2 ring-rose-500/25 bg-rose-50/40' } },
  { role: 'LAB_OFFICER', label: 'Lab officer', icon: FlaskConical,
    tone: { chip: 'bg-gradient-to-br from-sky-500 to-indigo-600', text: 'text-sky-700', on: 'border-sky-400 ring-2 ring-sky-500/25 bg-sky-50/40' } },
  { role: 'ADMIN', label: 'Admin', icon: ShieldCheck,
    tone: { chip: 'bg-gradient-to-br from-amber-400 to-orange-600', text: 'text-amber-700', on: 'border-amber-400 ring-2 ring-amber-500/25 bg-amber-50/40' } },
];

/** A blood bag, drawn: hanger, bag, fill line, label, tube */
function BloodBag() {
  return (
    <svg viewBox="0 0 220 300" className="h-72 w-auto drop-shadow-[0_20px_40px_rgba(220,38,38,0.25)]" aria-hidden="true">
      <defs>
        <linearGradient id="bag-blood" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ef4444" /><stop offset="1" stopColor="#991b1b" />
        </linearGradient>
        <linearGradient id="bag-shine" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0.35" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <circle cx="110" cy="16" r="9" fill="none" stroke="#64748b" strokeWidth="4" />
      <rect x="40" y="28" width="140" height="210" rx="26" fill="#f8fafc" fillOpacity="0.1" stroke="#cbd5e1" strokeOpacity="0.5" strokeWidth="3" />
      <clipPath id="bag-in"><rect x="43" y="31" width="134" height="204" rx="23" /></clipPath>
      <g clipPath="url(#bag-in)">
        <rect x="40" y="88" width="140" height="160" fill="url(#bag-blood)">
          <animate attributeName="y" values="90;84;90" dur="5s" repeatCount="indefinite" />
        </rect>
        <path d="M40 92 Q75 80 110 92 T180 92 V100 H40Z" fill="#f87171" opacity="0.7">
          <animate attributeName="d" dur="5s" repeatCount="indefinite"
            values="M40 92 Q75 80 110 92 T180 92 V100 H40Z;M40 86 Q75 98 110 86 T180 86 V100 H40Z;M40 92 Q75 80 110 92 T180 92 V100 H40Z" />
        </path>
        <rect x="52" y="34" width="22" height="196" rx="11" fill="url(#bag-shine)" />
      </g>
      <rect x="70" y="140" width="80" height="44" rx="6" fill="#fff" fillOpacity="0.92" />
      <text x="110" y="160" textAnchor="middle" fontSize="16" fontWeight="700" fill="#991b1b" fontFamily="Segoe UI, sans-serif">O+</text>
      <text x="110" y="176" textAnchor="middle" fontSize="9" fill="#475569" fontFamily="Cascadia Mono, monospace">BAG-0042</text>
      <path d="M110 238 V262 Q110 280 128 282 H170" fill="none" stroke="#b91c1c" strokeWidth="5" strokeLinecap="round" />
      <circle cx="176" cy="282" r="6" fill="#b91c1c" />
    </svg>
  );
}

/** Donor -> Lab -> Patient, with a glow travelling along the line */
function Journey() {
  const steps = [
    { icon: HeartHandshake, label: 'Donor' },
    { icon: FlaskConical, label: 'Lab' },
    { icon: UserRound, label: 'Patient' },
  ];
  return (
    <div className="relative mx-auto w-full max-w-sm">
      <div className="absolute top-6 right-10 left-10 h-0.5 overflow-hidden rounded bg-slate-700">
        <span className="login-glow absolute inset-y-0 w-16 rounded bg-gradient-to-r from-transparent via-red-400 to-transparent" />
      </div>
      <div className="relative flex justify-between">
        {steps.map(({ icon: Icon, label }) => (
          <div key={label} className="flex w-20 flex-col items-center gap-2">
            <span className="flex size-12 items-center justify-center rounded-full bg-slate-800 text-red-300 ring-4 ring-slate-900"><Icon className="size-5" /></span>
            <span className="text-xs font-medium text-slate-300">{label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function LoginPage() {
  const { user, signIn } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;
  const accounts = useApi<Account[]>('/auth/accounts');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to={ROLE_HOME[user.role]} replace />;

  const pick = (u: string) => { setUsername(u); setError(''); document.getElementById('pw')?.focus(); };
  const roleOf = accounts.data?.find((a) => a.username === username)?.staff_role;

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-slate-900 p-12 text-slate-300 lg:flex">
        <div className="pointer-events-none absolute -top-32 -right-32 size-96 rounded-full bg-red-600/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 -left-24 size-96 rounded-full bg-rose-500/10 blur-3xl" />
        <div className="relative flex items-center gap-2.5">
          <span className="relative flex size-9 items-center justify-center">
            <span className="absolute inset-0 animate-ping rounded-full bg-red-500/30 [animation-duration:2.4s]" />
            <svg viewBox="0 0 24 24" className="relative size-8 text-red-500" aria-hidden="true"><path fill="currentColor" d="M12 2c3.5 4.6 7 8.6 7 12.5A7 7 0 0 1 5 14.5C5 10.6 8.5 6.6 12 2z" /></svg>
          </span>
          <span className="font-semibold text-white">Blood Bank Provenance System</span>
        </div>
        <div className="relative space-y-10">
          <div className="flex justify-center"><BloodBag /></div>
          <Journey />
          <div className="mx-auto max-w-md text-center">
            <h1 className="text-2xl leading-tight font-semibold text-white">Every bag, from donor to patient, with the reason for every change.</h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-400">
              Each action is recorded with who did it, when and why. A positive test or a fridge failure found later
              is traced to every affected bag and patient automatically.
            </p>
          </div>
        </div>
        <p className="relative text-xs text-slate-500">CSE464 term project · Oracle Database 23ai</p>
      </div>

      <div className="relative flex items-center justify-center overflow-hidden bg-gradient-to-br from-rose-50 via-white to-red-100/70 p-6 sm:p-10">
        {/* soft colour behind the card: two blurred blobs and a faint dot grid */}
        <div className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-red-300/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-20 size-96 rounded-full bg-rose-300/25 blur-3xl" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(225,29,72,0.10)_1px,transparent_1px)] [background-size:22px_22px]" />

        <form className="relative w-full max-w-[520px] overflow-hidden rounded-2xl bg-white shadow-2xl shadow-red-900/15 ring-1 ring-rose-200/70"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError('');
            try {
              const u = await signIn(username, password);
              navigate(from && from !== '/login' ? from : ROLE_HOME[u.role], { replace: true });
            } catch (err) {
              setError((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}>
          <div className="relative overflow-hidden bg-gradient-to-r from-red-700 via-red-600 to-rose-500 px-8 py-6 text-white sm:px-10">
            <div className="pointer-events-none absolute -top-10 -right-6 size-32 rounded-full bg-white/10" />
            <div className="pointer-events-none absolute -bottom-12 right-20 size-24 rounded-full bg-white/10" />
            <div className="relative flex items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25"><LogIn className="size-5" /></span>
              <div>
                <h2 className="text-2xl font-semibold text-white">Sign in</h2>
                <p className="text-sm text-rose-100">Use your staff account.</p>
              </div>
            </div>
          </div>

          <div className="space-y-5 p-5 sm:space-y-6 sm:p-10">
            <div className="rounded-xl bg-rose-50/70 p-4 ring-1 ring-rose-200/70">
              <p className="flex items-center gap-1.5 text-xs font-medium text-rose-900"><KeyRound className="size-3.5 text-rose-600" />
                Demo accounts: every account uses the password <b>123456</b></p>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
                {ROLES.map(({ role, label, icon: Icon, tone }) => {
                  const list = accounts.data?.filter((a) => a.staff_role === role) ?? [];
                  const on = roleOf === role;
                  const card = cn('flex h-full flex-col gap-2 rounded-lg border bg-white p-3 text-left transition',
                    on ? tone.on : 'border-slate-200 hover:-translate-y-0.5 hover:shadow-md');
                  const head = (
                    <span className="flex items-center gap-1.5 text-[13px] font-semibold whitespace-nowrap text-slate-800">
                      <span className={cn('flex size-6 shrink-0 items-center justify-center rounded-md text-white shadow-sm', tone.chip)}><Icon className="size-3.5" /></span>{label}
                    </span>
                  );
                  if (role === 'ADMIN' || list.length <= 1) {
                    const a = list[0];
                    return (
                      <button key={role} type="button" disabled={!a} onClick={() => a && pick(a.username)} className={card}>
                        {head}
                        <span className="truncate text-xs text-slate-600">{a ? a.full_name : '…'}</span>
                        <span className={cn('mono mt-auto text-xs', tone.text)}>{a?.username}</span>
                      </button>
                    );
                  }
                  return (
                    <div key={role} className={card}>
                      {head}
                      <select aria-label={`${label} account`} className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs focus:border-red-400 focus:outline-none"
                        value={on ? username : ''} onChange={(e) => e.target.value && pick(e.target.value)}>
                        <option value="">Choose…</option>
                        {list.map((a) => <option key={a.username} value={a.username}>{a.full_name} · {a.username}</option>)}
                      </select>
                      <span className={cn('mt-auto text-xs', tone.text)}>{list.length} accounts</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Username</span>
              <span className="relative block">
                <UserRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-rose-400" />
                <input className="input h-11 bg-slate-50 pl-10 text-base focus:bg-white" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus />
              </span>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Password</span>
              <span className="relative block">
                <Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-rose-400" />
                <input id="pw" className="input h-11 bg-slate-50 pl-10 text-base focus:bg-white" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              </span>
            </label>
            {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <Button type="submit" variant="primary" className="h-11 w-full bg-gradient-to-r from-red-700 to-rose-600 text-base shadow-lg shadow-red-600/25 hover:from-red-800 hover:to-rose-700" busy={busy}>Sign in</Button>
            <p className="flex items-center justify-center gap-1.5 text-xs text-slate-400"><ShieldCheck className="size-3.5" />Every sign-in is recorded with the time</p>
          </div>
        </form>
      </div>
    </div>
  );
}

