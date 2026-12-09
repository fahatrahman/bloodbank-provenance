// Blood Bank Provenance System - CSE464 Term Project
// backend/src/types.ts
export type StaffRole = 'FRONT_DESK' | 'LAB_OFFICER' | 'ADMIN';

export interface SessionUser {
  staffId: number;
  username: string;
  fullName: string;
  role: StaffRole;
  facilityId: number;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
    }
  }
}
