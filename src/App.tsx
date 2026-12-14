import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { StudentSubNav } from './components/StudentSubNav';
import { Footer } from './components/Footer';
import { HomePage } from './pages/HomePage';
import {
  AboutPage,
  ContactPage,
  DepartmentsPage,
  FaqPage,
  HowItWorksPage,
  PricingPage,
  PrivacyPage,
  TermsPage,
} from './pages/PublicPages';
import {
  AdminLoginPage,
  CompleteProfileView,
  LoginPage,
  RegisterPage,
} from './pages/AuthPages';
import { SubscriptionPage } from './pages/SubscriptionPage';
import {
  NotificationsPage,
  StudentDashboardPage,
  StudentProfilePage,
} from './pages/StudentDashboardPage';
import { StudyMaterialsPage } from './pages/StudyMaterialsPage';
import { ExamEnginePage, ExamResultsPage } from './pages/ExamEnginePage';
import { AiAssistantPage } from './pages/AiAssistantPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';

const WorkspaceLoading: React.FC = () => (
  <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 animate-pulse space-y-4">
      <div className="h-6 w-56 bg-slate-200 dark:bg-slate-800 rounded" />
      <div className="h-4 w-96 max-w-full bg-slate-200 dark:bg-slate-800 rounded" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4">
        <div className="h-28 bg-slate-100 dark:bg-slate-800/60 rounded-lg" />
        <div className="h-28 bg-slate-100 dark:bg-slate-800/60 rounded-lg" />
        <div className="h-28 bg-slate-100 dark:bg-slate-800/60 rounded-lg" />
      </div>
    </div>
  </div>
);

const AppShell: React.FC = () => {
  const {
    authReady,
    user,
    student,
    isAdmin,
    route,
    toasts,
    dismissToast,
    pendingRouteConfirm,
    confirmLeaveExam,
    cancelLeaveExam,
  } = useApp();

  const renderPage = () => {
    switch (route) {
      case 'home':
        return <HomePage />;
      case 'about':
        return <AboutPage />;
      case 'how-it-works':
        return <HowItWorksPage />;
      case 'departments':
        return <DepartmentsPage />;
      case 'pricing':
        return <PricingPage />;
      case 'contact':
        return <ContactPage />;
      case 'faq':
        return <FaqPage />;
      case 'privacy':
        return <PrivacyPage />;
      case 'terms':
        return <TermsPage />;
      case 'register':
        return <RegisterPage />;
      case 'login':
        return <LoginPage />;
      case 'admin-login':
        return <AdminLoginPage />;
      case 'admin':
        if (!authReady) return <WorkspaceLoading />;
        if (!user || !isAdmin) return <AdminLoginPage />;
        return <AdminDashboardPage />;
      case 'dashboard':
      case 'materials':
      case 'exams':
      case 'results':
      case 'ai-assistant':
      case 'profile':
      case 'payments':
      case 'notifications': {
        if (!authReady) return <WorkspaceLoading />;
        if (!user) return <LoginPage />;
        if (!student && !isAdmin) return <CompleteProfileView />;
        if (route === 'dashboard') return <StudentDashboardPage />;
        if (route === 'materials') return <StudyMaterialsPage />;
        if (route === 'exams') return <ExamEnginePage />;
        if (route === 'results') return <ExamResultsPage />;
        if (route === 'ai-assistant') return <AiAssistantPage />;
        if (route === 'profile') return <StudentProfilePage />;
        if (route === 'payments') return <SubscriptionPage />;
        return <NotificationsPage />;
      }
      default:
        return <HomePage />;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] dark:bg-[#0B1118] text-slate-900 dark:text-slate-100">
      <Navbar />
      {user && <StudentSubNav />}

      <main className="flex-1">{renderPage()}</main>

      <Footer />

      {/* Toast Notification Stack */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)]"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`flex items-start gap-3 p-4 rounded-xl border bg-white dark:bg-slate-900 shadow-lg ${
                t.tone === 'success'
                  ? 'border-emerald-300 dark:border-emerald-700'
                  : t.tone === 'error'
                    ? 'border-rose-300 dark:border-rose-700'
                    : 'border-slate-200 dark:border-slate-700'
              }`}
            >
              <div className="mt-0.5 shrink-0">
                {t.tone === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                ) : t.tone === 'error' ? (
                  <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                ) : (
                  <Info className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  {t.title}
                </div>
                {t.description && (
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                    {t.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                aria-label="Dismiss notification"
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Leave Active Exam Confirmation Dialog */}
      {pendingRouteConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-3 text-amber-700 dark:text-amber-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Leave Examination Session?
              </h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              You have an active examination in progress. Leaving this page now will discard your
              unsubmitted answers and stop the session timer.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={cancelLeaveExam}
                className="px-4 py-2 text-sm font-medium border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Stay in Exam
              </button>
              <button
                type="button"
                onClick={confirmLeaveExam}
                className="px-4 py-2 text-sm font-semibold bg-rose-600 hover:bg-rose-700 text-white rounded-lg cursor-pointer"
              >
                Leave Exam
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <AppShell />
      </AppProvider>
    </ErrorBoundary>
  );
}
