// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/lib/stock.ts
// Blood in stock per group and kind, and which groups a patient can receive
// (the same ABO / Rh rules as PKG_BANK.COMPATIBLE in the database).
import { useApi } from './api';

export const GROUPS = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'];
export const SHORT: Record<string, string> = { RBC: 'RCC', PLASMA: 'FFP', PLATELETS: 'PLT' };
type Row = { blood_group: string; component: string; n: number };

export function useStock() {
  const q = useApi<Row[]>('/stock', 15_000);
  const count = (group: string, component: string) =>
    q.data?.find((r) => r.blood_group === group && r.component === component)?.n ?? 0;
  return { ready: !!q.data, count };
}

const abo = (g: string) => g.replace(/[+-]/, '');
export function fits(component: string, donor: string, patient: string): boolean {
  const d = abo(donor), p = abo(patient);
  const rhOk = patient.endsWith('+') || donor.endsWith('-');
  if (component === 'PLASMA') return d === 'AB' || d === p || p === 'O';
  if (component === 'PLATELETS') return rhOk;
  return (d === 'O' || d === p || p === 'AB') && rhOk;
}

/** Bags in stock that could go to a patient of this group */
export function available(count: (g: string, c: string) => number, component: string, patient: string | null) {
  if (!patient) return null;
  return GROUPS.filter((g) => fits(component, g, patient)).reduce((sum, g) => sum + count(g, component), 0);
}
