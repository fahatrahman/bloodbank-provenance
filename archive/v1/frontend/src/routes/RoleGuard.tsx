// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/routes/RoleGuard.tsx
// Sends visitors who are not signed in to the sign-in page, and keeps each
// role out of the other roles' pages.
import { Navigate, Outlet, useLocation } from 'react-router';
import { ROLE_HOME, useAuth } from '../lib/auth';
import type { Role } from '../lib/types';
import { Loading } from '../components/ui';

export function RoleGuard({ roles }: { roles?: Role[] }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to={ROLE_HOME[user.role]} replace />;
  return <Outlet />;
}
