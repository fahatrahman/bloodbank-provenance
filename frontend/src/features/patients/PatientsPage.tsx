// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/patients/PatientsPage.tsx
// Every patient. Click one to see their requests and the blood they received.
import { UserRound } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useApi } from '../../lib/api';
import { useRoles } from '../../lib/roles';
import type { Patient } from '../../lib/types';
import { Button, Card, PageHeader, QueryView, Table } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { RegisterPatient } from './PatientForms';

export function PatientsPage() {
  const { desk } = useRoles();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const patients = useApi<Patient[]>(`/patients${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`);
  return (
    <>
      <PageHeader icon={UserRound} title="Patients" actions={desk && <Button variant="primary" onClick={() => setAdding(true)}>Register patient</Button>} />
      <Card padded={false} title="All patients"
        actions={<input className="input w-64" placeholder="Search name or hospital no." value={q} onChange={(e) => setQ(e.target.value)} />}>
        <QueryView q={patients}>{(rows) => (
          <Table head={['Name', 'Hospital no.', 'Group', 'Ward', 'Requests', 'Latest request']} empty={rows.length === 0}>
            {rows.map((p) => (
              <tr key={p.patient_id} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/patients/${p.patient_id}`)}>
                <td className="td font-medium text-slate-900">{p.full_name}</td>
                <td className="td mono">{p.hospital_no}</td>
                <td className="td">{p.blood_group ?? '-'}</td>
                <td className="td">{p.ward ?? '-'}</td>
                <td className="td tabular-nums">{p.requests}</td>
                <td className="td"><StatusBadge status={p.last_status} /></td>
              </tr>
            ))}
          </Table>
        )}</QueryView>
      </Card>
      <RegisterPatient open={adding} onClose={() => setAdding(false)} />
    </>
  );
}
