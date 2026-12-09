// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/App.tsx
// Layout for signed-in pages: side menu, stock (one slim row on a record's
// own page), then the routed page, which
// fades in when the page changes (motion).
// Below the lg size (phones, tablets) the side menu becomes a top bar with a
// menu button that slides the menu in; the page scrolls as a whole.
import { Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router';
import { motion } from 'motion/react';
import { Droplet, Menu } from 'lucide-react';
import { Navbar } from './components/Navbar';
import { StockBar } from './components/StockBar';

export default function App() {
  const { pathname } = useLocation();
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [pathname]);     // a page was picked: close the menu
  return (
    <div className="lg:flex lg:h-screen">
      <Navbar open={menu} onClose={() => setMenu(false)} />
      <header className="sticky top-0 z-30 flex items-center gap-3 bg-slate-950 px-4 py-2.5 text-white shadow-md lg:hidden">
        <button onClick={() => setMenu(true)} aria-label="Open the menu" className="-ml-1 rounded-lg p-1.5 hover:bg-white/10">
          <Menu className="size-5" />
        </button>
        <span className="flex size-7 items-center justify-center rounded-lg bg-red-600"><Droplet className="size-4 fill-white text-white" /></span>
        <span className="text-sm font-semibold">Blood Bank</span>
      </header>
      <main className="min-w-0 flex-1 lg:overflow-y-auto">
        <div className="mx-auto max-w-7xl px-3 py-4 sm:px-6 lg:px-8 lg:py-6">
          {/* a record's own page (/donors/5, /bags/26 ...) gets the slim stock row */}
          <StockBar compact={/\/\d+$/.test(pathname)} />
          <motion.div key={pathname} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: 'easeOut' }}>
            <Suspense fallback={<div className="p-6 text-sm text-slate-400">Loading…</div>}>
              <Outlet />
            </Suspense>
          </motion.div>
        </div>
      </main>
    </div>
  );
}
