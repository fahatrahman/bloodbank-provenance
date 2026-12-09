// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/FilterBar.tsx
// A search box that waits until typing stops before searching.
import { useEffect, useState } from 'react';

export function SearchBox({ onSearch, placeholder = 'Search…', initial = '' }: { onSearch: (q: string) => void; placeholder?: string; initial?: string }) {
  const [q, setQ] = useState(initial);
  useEffect(() => {
    const t = setTimeout(() => onSearch(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q, onSearch]);
  return <input type="search" className="input max-w-xs" placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} aria-label={placeholder} />;
}
