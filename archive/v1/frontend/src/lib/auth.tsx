// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/lib/auth.tsx
// Who is signed in. The session itself is an httpOnly cookie set by the API;
// the page only asks /auth/me who it belongs to.
import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import type { Role, User } from './types';

interface AuthState {
  user: User | null;
  loading: boolean;
  signIn: (username: string, password: string) => Promise<User>;
  signOut: () => Promise<void>;
}
const AuthContext = createContext<AuthState | null>(null);
const ME = ['/auth/me'];

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const me = useQuery<User | null>({
    queryKey: ME,
    queryFn: () => api.get<User | null>('/auth/me'),
    staleTime: Infinity,
  });
  // forget everything the previous user loaded, but keep watching /auth/me
  const switchUser = (user: User | null) => {
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== ME[0] });
    qc.setQueryData(ME, user);
  };

  useEffect(() => {
    const out = () => switchUser(null);
    window.addEventListener('bb:signed-out', out);
    return () => window.removeEventListener('bb:signed-out', out);
  }, [qc]);

  const value: AuthState = {
    user: me.data ?? null,
    loading: me.isLoading,
    signIn: async (username, password) => {
      const user = await api.post<User>('/auth/login', { username, password });
      switchUser(user);
      return user;
    },
    signOut: async () => {
      try { await api.post('/auth/logout'); } finally { switchUser(null); }
    },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}

export const ROLE_LABEL: Record<Role, string> = { FRONT_DESK: 'Front desk', LAB_OFFICER: 'Lab officer', ADMIN: 'Admin' };
export const ROLE_HOME: Record<Role, string> = { FRONT_DESK: '/desk/requests', LAB_OFFICER: '/lab/tests', ADMIN: '/admin' };
