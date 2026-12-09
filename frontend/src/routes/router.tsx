// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/routes/router.tsx
// Every page and who may open it. The admin may open everything.
import { lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import App from '../App';
import { RoleGuard } from './RoleGuard';
import { ROLE_HOME, useAuth } from '../lib/auth';
import { LoginPage } from '../features/auth/LoginPage';
// pages load on first visit (App.tsx shows 'Loading…'): smaller first download
const AlertsPage = lazy(() => import('../features/alerts/AlertsPage').then((m) => ({ default: m.AlertsPage })));
const DonorsPage = lazy(() => import('../features/donors/DonorsPage').then((m) => ({ default: m.DonorsPage })));
const DonorPage = lazy(() => import('../features/donors/DonorPage').then((m) => ({ default: m.DonorPage })));
const PatientsPage = lazy(() => import('../features/patients/PatientsPage').then((m) => ({ default: m.PatientsPage })));
const PatientPage = lazy(() => import('../features/patients/PatientPage').then((m) => ({ default: m.PatientPage })));
const RequestsPage = lazy(() => import('../features/requests/RequestsPage').then((m) => ({ default: m.RequestsPage })));
const RequestPage = lazy(() => import('../features/requests/RequestPage').then((m) => ({ default: m.RequestPage })));
const TestsPage = lazy(() => import('../features/tests/TestsPage').then((m) => ({ default: m.TestsPage })));
const BagsPage = lazy(() => import('../features/bags/BagsPage').then((m) => ({ default: m.BagsPage })));
const BagPage = lazy(() => import('../features/bags/BagPage').then((m) => ({ default: m.BagPage })));
const AuditPage = lazy(() => import('../features/admin/AuditPage').then((m) => ({ default: m.AuditPage })));
const StaffPage = lazy(() => import('../features/admin/StaffPage').then((m) => ({ default: m.StaffPage })));

function Home() {
  const { user } = useAuth();
  return <Navigate to={user ? ROLE_HOME[user.role] : '/login'} replace />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RoleGuard />}>
        <Route element={<App />}>
          <Route index element={<Home />} />
          {/* everyone */}
          <Route path="alerts" element={<AlertsPage />} />
          <Route path="donors" element={<DonorsPage />} />
          <Route path="donors/:id" element={<DonorPage />} />
          <Route path="patients" element={<PatientsPage />} />
          <Route path="patients/:id" element={<PatientPage />} />
          <Route path="requests" element={<RequestsPage />} />
          <Route path="requests/:id" element={<RequestPage />} />
          <Route path="bags/:id" element={<BagPage />} />
          {/* lab and admin */}
          <Route element={<RoleGuard roles={['LAB_OFFICER', 'ADMIN']} />}>
            <Route path="tests" element={<TestsPage />} />
            <Route path="bags" element={<BagsPage />} />
          </Route>
          {/* admin */}
          <Route element={<RoleGuard roles={['ADMIN']} />}>
            <Route path="decisions" element={<Navigate to="/alerts?view=decide" replace />} />
            <Route path="audit" element={<AuditPage />} />
            <Route path="staff" element={<StaffPage />} />
          </Route>
          <Route path="*" element={<Home />} />
        </Route>
      </Route>
    </Routes>
  );
}
