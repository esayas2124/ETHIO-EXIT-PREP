import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { PageRoute } from '../types';

export const Footer: React.FC = () => {
  const { navigate, theme, toggleTheme } = useApp();

  const linkGroups: Array<{ title: string; links: Array<{ label: string; route: PageRoute }> }> = [
    {
      title: 'Platform',
      links: [
        { label: 'Home', route: 'home' },
        { label: 'About Us', route: 'about' },
        { label: 'How It Works', route: 'how-it-works' },
        { label: 'Departments', route: 'departments' },
        { label: 'Subscription & Pricing', route: 'pricing' },
      ],
    },
    {
      title: 'Student Workspace',
      links: [
        { label: 'Register Account', route: 'register' },
        { label: 'Student Login', route: 'login' },
        { label: 'Student Dashboard', route: 'dashboard' },
        { label: 'Study Materials', route: 'materials' },
        { label: 'Interactive Exams', route: 'exams' },
        { label: 'AI Study Assistant', route: 'ai-assistant' },
      ],
    },
    {
      title: 'Account & Support',
      links: [
        { label: 'Exam Results', route: 'results' },
        { label: 'Student Profile', route: 'profile' },
        { label: 'Payment History', route: 'payments' },
        { label: 'Notifications', route: 'notifications' },
        { label: 'Frequently Asked Questions', route: 'faq' },
        { label: 'Contact Us', route: 'contact' },
      ],
    },
    {
      title: 'Governance',
      links: [
        { label: 'Privacy Policy', route: 'privacy' },
        { label: 'Terms and Conditions', route: 'terms' },
        { label: 'Administrator Login', route: 'admin-login' },
        { label: 'Administrator Dashboard', route: 'admin' },
      ],
    },
  ];

  return (
    <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1118] mt-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-10">
          <div className="lg:col-span-2 space-y-4">
            <div className="text-xl font-display font-bold text-slate-900 dark:text-white">
              ETHIO EXIT PREP
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-sm">
              Prepare Smart. Practice More. Pass with Confidence. Structured undergraduate exit
              examination preparation for Ethiopian university students across 27+ departments.
            </p>
            <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
              <div>Official Support: ESAYASHAILU1221@GMAIL.COM</div>
              <div>Subscription Fee: 300 ETB per academic department</div>
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
              <span>{theme === 'light' ? 'Switch to Dark Mode' : 'Switch to Light Mode'}</span>
            </button>
          </div>

          {linkGroups.map((group) => (
            <div key={group.title} className="space-y-3">
              <h3 className="text-xs font-semibold tracking-wider text-slate-900 dark:text-slate-200">
                {group.title}
              </h3>
              <ul className="space-y-2">
                {group.links.map((item) => (
                  <li key={item.route}>
                    <button
                      type="button"
                      onClick={() => navigate(item.route)}
                      className="text-sm text-slate-600 dark:text-slate-400 hover:text-emerald-800 dark:hover:text-emerald-400 transition-colors text-left cursor-pointer"
                    >
                      {item.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-12 pt-6 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div>© {new Date().getFullYear()} ETHIO EXIT PREP. All rights reserved.</div>
          <div>Built for Ethiopian University Exit Examination Candidates</div>
        </div>
      </div>
    </footer>
  );
};
