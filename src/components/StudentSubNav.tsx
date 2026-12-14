import React from 'react';
import {
  Bell,
  BookOpen,
  ClipboardCheck,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Shield,
  Sparkles,
  Trophy,
  UserCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { PageRoute } from '../types';

export const StudentSubNav: React.FC = () => {
  const { route, navigate, student, isAdmin, notifications, logout } = useApp();
  const unreadCount = notifications.filter((n) => !n.read).length;

  const tabs: Array<{ label: string; target: PageRoute; icon: React.ReactNode }> = [
    { label: 'Dashboard', target: 'dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { label: 'Study Library', target: 'materials', icon: <BookOpen className="w-4 h-4" /> },
    { label: 'Mock Exams', target: 'exams', icon: <ClipboardCheck className="w-4 h-4" /> },
    { label: 'Results', target: 'results', icon: <Trophy className="w-4 h-4" /> },
    { label: 'AI Tutor', target: 'ai-assistant', icon: <Sparkles className="w-4 h-4" /> },
    { label: 'Payments', target: 'payments', icon: <CreditCard className="w-4 h-4" /> },
    { label: 'Profile', target: 'profile', icon: <UserCircle className="w-4 h-4" /> },
    {
      label: unreadCount > 0 ? `Alerts (${unreadCount})` : 'Alerts',
      target: 'notifications',
      icon: <Bell className="w-4 h-4" />,
    },
  ];

  return (
    <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4 overflow-x-auto">
        <div className="flex items-center gap-1.5 min-w-max">
          {tabs.map((tab) => {
            const active = route === tab.target;
            return (
              <button
                key={tab.target}
                type="button"
                onClick={() => navigate(tab.target)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-emerald-900 dark:text-emerald-300 border border-slate-200 dark:border-slate-700'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-slate-800/60'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
          {isAdmin && (
            <button
              type="button"
              onClick={() => navigate('admin')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                route === 'admin'
                  ? 'bg-emerald-800 text-white'
                  : 'text-emerald-800 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
              }`}
            >
              <Shield className="w-4 h-4" />
              <span>Admin Console</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0 text-xs">
          {student && (
            <span className="hidden lg:inline text-slate-500 dark:text-slate-400 whitespace-nowrap">
              {student.departmentName} · {student.subscriptionStatus === 'active' ? 'Active' : student.subscriptionStatus}
            </span>
          )}
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );
};
