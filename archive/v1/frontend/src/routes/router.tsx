// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/routes/router.tsx
// Every page and who may open it.
import { Navigate, Route, Routes } from 'react-router';
import App from '../App';
import { RoleGuard } from './RoleGuard';
import { ROLE_HOME, useAuth } from '../lib/auth';
import { LoginPage } from '../features/auth/LoginPage';
import { AlertsPage } from '../features/common/AlertsPage';
import { RequestDetailPage } from '../features/requests/RequestDetailPage';
import { DonorsPage } from '../features/front-desk/DonorForm';
import { PatientsPage } from '../features/front-desk/PatientForm';
import { RequestsPage } from '../features/front-desk/RequestForm';
import { CollectionsPage } from '../features/lab/CollectionsPage';
import { TestsPage } from '../features/lab/TestsPage';
import { StockPage } from '../features/lab/StockPage';
import { CrossmatchPage } from '../features/lab/CrossmatchPage';
import { AdminDashboard } from '../features/admin/AdminDashboard';
import { AuditLogPage } from '../features/admin/AuditLogPage';
import { RecordsPage } from '../features/admin/RecordsPage';
import { StaffPage } from '../features/admin/StaffPage';
import { LoginsPage } from '../features/admin/LoginsPage';
import { BagTimelinePage } from '../features/trace/BagTimelinePage';
import { LineagePage } from '../features/trace/LineagePage';
import { PeoplePage } from '../features/trace/PeoplePage';
import { TimeTravelPage } from '../features/trace/TimeTravelPage';
import { ContextPage } from '../features/trace/ContextPage';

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
          <Route path="alerts" element={<AlertsPage />} />
          <Route path="requests/:id" element={<RequestDetailPage />} />
          <Route element={<RoleGuard roles={['FRONT_DESK']} />}>
            <Route path="desk" element={<Navigate to="/desk/requests" replace />} />
            <Route path="desk/donors" element={<DonorsPage />} />
            <Route path="desk/patients" element={<PatientsPage />} />
            <Route path="desk/requests" element={<RequestsPage />} />
          </Route>
          <Route element={<RoleGuard roles={['LAB_OFFICER']} />}>
            <Route path="lab" element={<Navigate to="/lab/tests" replace />} />
            <Route path="lab/collections" element={<CollectionsPage />} />
            <Route path="lab/tests" element={<TestsPage />} />
            <Route path="lab/donations" element={<Navigate to="/lab/collections" replace />} />
            <Route path="lab/stock" element={<StockPage />} />
            <Route path="lab/inventory" element={<Navigate to="/lab/stock" replace />} />
            <Route path="lab/fridges" element={<Navigate to="/lab/stock?tab=fridges" replace />} />
            <Route path="lab/requests" element={<CrossmatchPage />} />
          </Route>
          <Route element={<RoleGuard roles={['ADMIN']} />}>
            <Route path="admin" element={<AdminDashboard />} />
            <Route path="admin/audit" element={<AuditLogPage />} />
            <Route path="admin/records" element={<RecordsPage />} />
            <Route path="admin/staff" element={<StaffPage />} />
            <Route path="admin/logins" element={<LoginsPage />} />
          </Route>
          <Route element={<RoleGuard roles={['LAB_OFFICER', 'ADMIN']} />}>
            <Route path="trace/bag/:barcode?" element={<BagTimelinePage />} />
            <Route path="trace/lineage/:barcode?" element={<LineagePage />} />
            <Route path="trace/people" element={<PeoplePage />} />
            <Route path="trace/time" element={<TimeTravelPage />} />
            <Route path="trace/context/:id" element={<ContextPage />} />
          </Route>
          <Route path="*" element={<Home />} />
        </Route>
      </Route>
    </Routes>
  );
}
