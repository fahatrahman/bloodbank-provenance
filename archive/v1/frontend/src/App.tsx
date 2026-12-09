// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/App.tsx
// Layout for signed-in pages: side menu + the routed page.
import { Outlet } from 'react-router';
import { Navbar } from './components/Navbar';

export default function App() {
  return (
    <div className="flex h-screen">
      <Navbar />
      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-7xl px-8 py-8"><Outlet /></div>
      </main>
    </div>
  );
}
