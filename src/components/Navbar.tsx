import React, { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { PageRoute } from '../types';

export const Navbar: React.FC = () => {
  const { user, isAdmin, navigate, route } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navLinks: Array<{ label: string; target: PageRoute }> = [
    { label: 'Departments', target: 'departments' },
    { label: 'How It Works', target: 'how-it-works' },
    { label: 'Pricing', target: 'pricing' },
    { label: 'About', target: 'about' },
    { label: 'Contact', target: 'contact' },
  ];

  const handleNav = (target: PageRoute) => {
    setMobileOpen(false);
    navigate(target);
  };

  const primaryActionTarget: PageRoute = isAdmin ? 'admin' : user ? 'dashboard' : 'login';
  const primaryActionLabel = isAdmin ? 'Admin Console' : user ? 'Student Portal' : 'Sign In';

  return (
    <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#0B1118]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-element Wordmark */}
        <button
          type="button"
          onClick={() => handleNav('home')}
          className="text-lg font-display font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          ETHIO EXIT PREP
        </button>

        {/* Zone 2: 5 concise single-line text links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
          {navLinks.map((item) => (
            <button
              key={item.target}
              type="button"
              onClick={() => handleNav(item.target)}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-emerald-800 dark:hover:text-emerald-400 hover:underline underline-offset-4 cursor-pointer ${
                route === item.target
                  ? 'text-emerald-800 dark:text-emerald-400 underline'
                  : ''
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Zone 3: 1 primary CTA button + mobile menu trigger */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => handleNav(primaryActionTarget)}
            className="hidden sm:inline-flex items-center justify-center px-4 py-2 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-600 dark:hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {primaryActionLabel}
          </button>

          <button
            type="button"
            aria-label="Toggle navigation menu"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1118] px-4 py-4 space-y-2">
          {navLinks.map((item) => (
            <button
              key={item.target}
              type="button"
              onClick={() => handleNav(item.target)}
              className="block w-full text-left px-3 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {item.label}
            </button>
          ))}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => handleNav(primaryActionTarget)}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-800 dark:bg-emerald-600 rounded-lg"
            >
              {primaryActionLabel}
            </button>
            {!user && (
              <button
                type="button"
                onClick={() => handleNav('register')}
                className="w-full py-2.5 px-4 text-sm font-semibold text-emerald-900 dark:text-emerald-300 border border-emerald-800/30 dark:border-emerald-500/40 rounded-lg"
              >
                Register Student Account
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
