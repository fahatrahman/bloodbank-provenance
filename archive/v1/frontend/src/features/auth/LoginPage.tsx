// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/auth/LoginPage.tsx
// Sign-in. Every attempt, failed or not, is written to LOGIN_AUDIT.
import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { ROLE_HOME, useAuth } from '../../lib/auth';
import { Button, Field } from '../../components/ui';

const DEMO = [
  { label: 'Front desk', user: 'desk1' },
  { label: 'Lab officer', user: 'lab1' },
  { label: 'Admin', user: 'admin' },
];

export function LoginPage() {
  const { user, signIn } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to={ROLE_HOME[user.role]} replace />;

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-slate-900 p-12 text-slate-300 lg:flex">
        <div className="flex items-center gap-2.5">
          <svg viewBox="0 0 24 24" className="size-8 text-red-500" aria-hidden="true"><path fill="currentColor" d="M12 2c3.5 4.6 7 8.6 7 12.5A7 7 0 0 1 5 14.5C5 10.6 8.5 6.6 12 2z" /></svg>
          <span className="font-semibold text-white">Blood Bank Provenance System</span>
        </div>
        <div className="max-w-md">
          <h1 className="text-3xl leading-tight font-semibold text-white">Every bag, from donor to patient, with the reason for every change.</h1>
          <p className="mt-4 text-sm leading-relaxed text-slate-400">
            Each action is recorded with who did it, when and why, with the values before and after.
            A positive test or a fridge failure found later is traced to every affected bag and patient automatically.
          </p>
        </div>
        <p className="text-xs text-slate-500">CSE464 term project · Oracle Database 23ai</p>
      </div>
      <div className="flex items-center justify-center p-8">
        <form className="w-full max-w-sm space-y-5" onSubmit={async (e) => {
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
          <div>
            <h2 className="text-xl font-semibold">Sign in</h2>
            <p className="mt-1 text-sm text-slate-500">Use your staff account.</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <p className="text-xs font-medium text-slate-600">Demo accounts: every account uses the password <b>123456</b></p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {DEMO.map((d) => (
                <button key={d.user} type="button" onClick={() => { setUsername(d.user); document.getElementById('pw')?.focus(); }}
                  className={`rounded-md border px-2 py-2 text-left text-xs hover:bg-slate-50 ${username === d.user ? 'border-red-400 ring-2 ring-red-500/20' : 'border-slate-200'}`}>
                  <span className="block font-semibold text-slate-800">{d.label}</span>
                  <span className="mono text-slate-500">{d.user}</span>
                </button>
              ))}
            </div>
          </div>
          <Field label="Username">
            <input className="input" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus />
          </Field>
          <Field label="Password">
            <input id="pw" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <Button type="submit" variant="primary" className="w-full" busy={busy}>Sign in</Button>
        </form>
      </div>
    </div>
  );
}
