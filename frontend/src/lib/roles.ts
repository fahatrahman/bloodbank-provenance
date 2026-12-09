// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/lib/roles.ts
// What the signed-in person may do on screen. The front desk registers and
// requests, the lab decides, the admin only watches (stock and history).
import { useAuth } from './auth';

export function useRoles() {
  const role = useAuth().user?.role;
  return {
    role,
    desk: role === 'FRONT_DESK',
    lab: role === 'LAB_OFFICER',
    admin: role === 'ADMIN',
  };
}
