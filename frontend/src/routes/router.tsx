// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/routes/router.tsx
// Every page and who may open it. The admin may open everything.
import { Navigate, Route, Routes } from 'react-router';
import App from '../App';
import { RoleGuard } from './RoleGuard';
import { ROLE_HOME, useAuth } from '../lib/auth';
import { LoginPage } from '../features/auth/LoginPage';
import { AlertsPage } from '../features/alerts/AlertsPage';
import { DonorsPage } from '../features/donors/DonorsPage';
import { DonorPage } from '../features/donors/DonorPage';
import { PatientsPage } from '../features/patients/PatientsPage';
import { PatientPage } from '../features/patients/PatientPage';
import { RequestsPage } from '../features/requests/RequestsPage';
import { RequestPage } from '../features/requests/RequestPage';
import { TestsPage } from '../features/tests/TestsPage';
import { BagsPage } from '../features/bags/BagsPage';
import { BagPage } from '../features/bags/BagPage';
import { AuditPage } from '../features/admin/AuditPage';
import { StaffPage } from '../features/admin/StaffPage';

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
