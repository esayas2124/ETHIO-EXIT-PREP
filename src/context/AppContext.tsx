
import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
} from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { auth } from '../firebase';
import {
  AnnouncementItem,
  Department,
  ExamAttempt,
  NotificationItem,
  PageRoute,
  PaymentConfig,
  StudentProfile,
} from '../types';
import {
  DEFAULT_PAYMENT_CONFIG,
  INITIAL_DEPARTMENTS,
} from '../data/ethiopiaCatalog';
import {
  loadAnnouncements,
  loadDepartments,
  loadNotifications,
  loadPaymentConfig,
  loadStudentAttempts,
  subscribeStudentProfile,
} from '../services/firestoreService';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: 'success' | 'error' | 'info';
}

interface AppContextValue {
  authReady: boolean;
  user: User | null;
  student: StudentProfile | null;
  isAdmin: boolean;
  departments: Department[];
  paymentConfig: PaymentConfig;
  notifications: NotificationItem[];
  announcements: AnnouncementItem[];
  attempts: ExamAttempt[];
  lastExamAttempt: ExamAttempt | null;
  setLastExamAttempt: (attempt: ExamAttempt | null) => void;
  route: PageRoute;
  navigate: (nextRoute: PageRoute) => void;
  selectedDepartmentFilter: string | null;
  setSelectedDepartmentFilter: (deptId: string | null) => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  toast: (
    title: string,
    description?: string,
    tone?: 'success' | 'error' | 'info',
  ) => void;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  logout: () => Promise<void>;
  refreshUserData: () => Promise<void>;
  isExamInProgress: boolean;
  setIsExamInProgress: (val: boolean) => void;
  pendingRouteConfirm: PageRoute | null;
  confirmLeaveExam: () => void;
  cancelLeaveExam: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const PRIMARY_ADMIN_EMAILS = [
  'serekebirhan19@gmail.com',
  'esayashailu1221@gmail.com',
];

const VALID_ROUTES: PageRoute[] = [
  'home',
  'about',
  'how-it-works',
  'departments',
  'pricing',
  'register',
  'login',
  'dashboard',
  'materials',
  'exams',
  'results',
  'ai-assistant',
  'profile',
  'payments',
  'notifications',
  'contact',
  'faq',
  'privacy',
  'terms',
  'admin-login',
  'admin',
];

function parseHashRoute(): PageRoute {
  const hash = window.location.hash.replace(/^#\/?/, '').trim() as PageRoute;
  return VALID_ROUTES.includes(hash) ? hash : 'home';
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [student, setStudent] = useState<StudentProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  const [departments, setDepartments] = useState<Department[]>(
    INITIAL_DEPARTMENTS.map((d) => ({ ...d, updatedAt: null })),
  );

  const [paymentConfig, setPaymentConfig] =
    useState<PaymentConfig>(DEFAULT_PAYMENT_CONFIG);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [lastExamAttempt, setLastExamAttempt] =
    useState<ExamAttempt | null>(null);

  const [route, setRoute] = useState<PageRoute>(parseHashRoute);
  const [selectedDepartmentFilter, setSelectedDepartmentFilter] =
    useState<string | null>(null);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [isExamInProgress, setIsExamInProgress] = useState(false);
  const [pendingRouteConfirm, setPendingRouteConfirm] =
    useState<PageRoute | null>(null);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('eep_theme');
    if (saved === 'dark' || saved === 'light') return saved;
    return 'light';
  });

  // ---------------------------------------------------------
  // Theme
  // ---------------------------------------------------------

  useEffect(() => {
    const root = document.documentElement;

    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }

    localStorage.setItem('eep_theme', theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  // ---------------------------------------------------------
  // Notifications and toast messages
  // ---------------------------------------------------------

  const toast = useCallback(
    (
      title: string,
      description?: string,
      tone: 'success' | 'error' | 'info' = 'info',
    ) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      setToasts((prev) => [
        ...prev.slice(-3),
        { id, title, description, tone },
      ]);

      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5000);
    },
    [],
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // ---------------------------------------------------------
  // Navigation
  // ---------------------------------------------------------

  const executeNavigation = useCallback((nextRoute: PageRoute) => {
    setRoute(nextRoute);
    window.location.hash = nextRoute === 'home' ? '' : `#/${nextRoute}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigate = useCallback(
    (nextRoute: PageRoute) => {
      if (
        isExamInProgress &&
        route === 'exams' &&
        nextRoute !== 'exams'
      ) {
        setPendingRouteConfirm(nextRoute);
        return;
      }

      executeNavigation(nextRoute);
    },
    [isExamInProgress, route, executeNavigation],
  );

  const confirmLeaveExam = useCallback(() => {
    if (pendingRouteConfirm) {
      setIsExamInProgress(false);
      executeNavigation(pendingRouteConfirm);
      setPendingRouteConfirm(null);
    }
  }, [pendingRouteConfirm, executeNavigation]);

  const cancelLeaveExam = useCallback(() => {
    setPendingRouteConfirm(null);
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHashRoute());
    };

    window.addEventListener('hashchange', onHashChange);

    return () => {
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  // ---------------------------------------------------------
  // Public department catalog
  // ---------------------------------------------------------

  useEffect(() => {
    loadDepartments()
      .then((list) => {
        if (list.length > 0) {
          setDepartments(list);
        }
      })
      .catch(() => {
        // Keep the locally initialized department catalog.
      });
  }, []);

  // ---------------------------------------------------------
  // Clear private user information
  // ---------------------------------------------------------

  const clearPrivateUserData = useCallback(() => {
    setStudent(null);
    setIsAdmin(false);
    setNotifications([]);
    setAnnouncements([]);
    setAttempts([]);
  }, []);

  // ---------------------------------------------------------
  // Refresh authenticated user data
  // ---------------------------------------------------------

  const refreshUserData = useCallback(async () => {
    const currentUser = auth.currentUser;

    if (!currentUser) {
      setUser(null);
      clearPrivateUserData();
      return;
    }

    // Refresh Firebase's user information before trusting
    // the email verification status.
    await currentUser.reload();

    if (auth.currentUser?.uid !== currentUser.uid) {
      return;
    }

    setUser(currentUser);

    // Never load private student information for an
    // account whose email has not been verified.
    if (currentUser.emailVerified !== true) {
      clearPrivateUserData();
      return;
    }

    // Force-refresh the ID token so custom claims are current.
    const tokenResult = await currentUser.getIdTokenResult(true);

    if (auth.currentUser?.uid !== currentUser.uid) {
      return;
    }

    const emailLower = currentUser.email?.trim().toLowerCase() || '';

    const isAllowedAdminEmail =
      PRIMARY_ADMIN_EMAILS.includes(emailLower);

    // An administrator must satisfy BOTH conditions:
    // 1. The email is on the authorized administrator list.
    // 2. The server-issued Firebase token has admin === true.
    const confirmedAdmin =
      isAllowedAdminEmail &&
      tokenResult.claims.admin === true;

    setIsAdmin(confirmedAdmin);

    // Load public payment configuration.
    try {
      const cfg = await loadPaymentConfig();

      if (auth.currentUser?.uid === currentUser.uid) {
        setPaymentConfig(cfg);
      }
    } catch {
      // Keep the existing payment configuration.
    }

    if (auth.currentUser?.uid !== currentUser.uid) {
      return;
    }

    try {
      if (confirmedAdmin) {
        const [notifs, anns] = await Promise.all([
          loadNotifications('ADMIN'),
          loadAnnouncements(null, true),
        ]);

        if (auth.currentUser?.uid !== currentUser.uid) {
          return;
        }

        setNotifications(notifs);
        setAnnouncements(anns);
        setAttempts([]);
      } else {
        const [notifs, userAttempts] = await Promise.all([
          loadNotifications(currentUser.uid),
          loadStudentAttempts(currentUser.uid),
        ]);

        if (auth.currentUser?.uid !== currentUser.uid) {
          return;
        }

        setNotifications(notifs);
        setAttempts(userAttempts);
      }
    } catch {
      // Private data failures must not grant additional access.
      setNotifications([]);
      setAttempts([]);

      if (confirmedAdmin) {
        setAnnouncements([]);
      }
    }
  }, [clearPrivateUserData]);

  // ---------------------------------------------------------
  // Firebase authentication listener
  // ---------------------------------------------------------

  useEffect(() => {
    let unsubscribeProfile: (() => void) | null = null;
    let authEventNumber = 0;

    const unsubscribeAuth = onAuthStateChanged(
      auth,
      async (firebaseUser) => {
        const thisEvent = ++authEventNumber;

        if (unsubscribeProfile) {
          unsubscribeProfile();
          unsubscribeProfile = null;
        }

        setAuthReady(false);
        setUser(firebaseUser);

        if (!firebaseUser) {
          clearPrivateUserData();
          setAuthReady(true);
          return;
        }

        // Start with no private data until verification and
        // the latest Firebase token have been checked.
        clearPrivateUserData();

        try {
          await refreshUserData();

          // Ignore an older authentication event if the user
          // changed accounts while the refresh was running.
          if (
            thisEvent !== authEventNumber ||
            auth.currentUser?.uid !== firebaseUser.uid
          ) {
            return;
          }

          // Only verified users may subscribe to their
          // private student profile.
          if (firebaseUser.emailVerified === true) {
            unsubscribeProfile = subscribeStudentProfile(
              firebaseUser.uid,
              (profile) => {
                if (
                  thisEvent === authEventNumber &&
                  auth.currentUser?.uid === firebaseUser.uid
                ) {
                  setStudent(profile);
                }
              },
            );
          }
        } catch {
          // If authentication refresh fails, fail closed.
          clearPrivateUserData();
        } finally {
          if (thisEvent === authEventNumber) {
            setAuthReady(true);
          }
        }
      },
    );

    return () => {
      authEventNumber++;
      unsubscribeAuth();

      if (unsubscribeProfile) {
        unsubscribeProfile();
      }
    };
  }, [refreshUserData, clearPrivateUserData]);

  // ---------------------------------------------------------
  // Keep announcements synchronized
  // ---------------------------------------------------------

  useEffect(() => {
    if (!user || user.emailVerified !== true) {
      setAnnouncements([]);
      return;
    }

    // Admin announcements are loaded in refreshUserData.
    if (isAdmin) {
      return;
    }

    const activeDeptId =
      student?.subscriptionStatus === 'active'
        ? student.subscribedDepartmentId
        : null;

    let cancelled = false;

    loadAnnouncements(activeDeptId, false)
      .then((list) => {
        if (!cancelled) {
          setAnnouncements(list);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAnnouncements([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    user,
    isAdmin,
    student?.subscriptionStatus,
    student?.subscribedDepartmentId,
  ]);

  // ---------------------------------------------------------
  // Logout
  // ---------------------------------------------------------

  const logout = useCallback(async () => {
    await signOut(auth);

    clearPrivateUserData();
    setUser(null);

    executeNavigation('home');

    toast(
      'Signed out',
      'You have securely logged out of your account.',
      'info',
    );
  }, [executeNavigation, toast, clearPrivateUserData]);

  // ---------------------------------------------------------
  // Context provider
  // ---------------------------------------------------------

  return (
    <AppContext.Provider
      value={{
        authReady,
        user,
        student,
        isAdmin,
        departments,
        paymentConfig,
        notifications,
        announcements,
        attempts,
        lastExamAttempt,
        setLastExamAttempt,
        route,
        navigate,
        selectedDepartmentFilter,
        setSelectedDepartmentFilter,
        theme,
        toggleTheme,
        toast,
        toasts,
        dismissToast,
        logout,
        refreshUserData,
        isExamInProgress,
        setIsExamInProgress,
        pendingRouteConfirm,
        confirmLeaveExam,
        cancelLeaveExam,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);

  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }

  return ctx;
}
