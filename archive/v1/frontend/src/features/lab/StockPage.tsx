// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/lab/StockPage.tsx
// Blood stock: the bags, and the fridges they are kept in.
import { useSearchParams } from 'react-router';
import { Tabs } from '../../components/ui';
import { InventoryPage } from './InventoryPage';
import { TemperaturePage } from './TemperaturePage';

export function StockPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'fridges' ? 'fridges' : 'bags';
  return (
    <>
      <div className="mb-5">
        <Tabs value={tab} onChange={(v) => setParams({ tab: v })} options={[{ value: 'bags', label: 'Bags' }, { value: 'fridges', label: 'Fridges' }]} />
      </div>
      {tab === 'bags' ? <InventoryPage /> : <TemperaturePage />}
    </>
  );
}
