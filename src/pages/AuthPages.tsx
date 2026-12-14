import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { AlertCircle, CheckCircle2, KeyRound, ShieldCheck } from 'lucide-react';
import { auth } from '../firebase';
import { useApp } from '../context/AppContext';
import { ETHIOPIAN_COLLEGES, ETHIOPIAN_UNIVERSITIES } from '../data/ethiopiaCatalog';
import { createStudentProfile, getStudentProfile } from '../services/firestoreService';
import { provisionSelfAdminOnServer, sendNotificationEmail } from '../services/apiClient';

export const RegisterPage: React.FC = () => {
  const { departments, selectedDepartmentFilter, navigate, toast, refreshUserData } = useApp();

  const defaultDept =
    departments.find((d) => d.id === selectedDepartmentFilter) || departments[0];

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [university, setUniversity] = useState(ETHIOPIAN_UNIVERSITIES[0]);
  const [college, setCollege] = useState(ETHIOPIAN_COLLEGES[0]);
  const [departmentId, setDepartmentId] = useState(defaultDept?.id || 'economics');
  const [graduationYear, setGraduationYear] = useState(2026);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingVerification, setPendingVerification] = useState(false);
  const [registeredCode, setRegisteredCode] = useState<string | null>(null);

  const selectedDeptObj = departments.find((d) => d.id === departmentId) || departments[0];

  const finalizeVerifiedStudentProfile = async (uid: string, verifiedEmail: string) => {
    const profile = await createStudentProfile({
      uid,
      fullName,
      email: verifiedEmail,
      phone,
      university,
      college,
      departmentId: selectedDeptObj.id,
      departmentName: selectedDeptObj.name,
      graduationYear,
    });

    await sendNotificationEmail('student_registered', {
      studentName: profile.fullName,
      studentEmail: profile.email,
      studentCode: profile.studentCode,
      university: profile.university,
      departmentName: profile.departmentName,
      status: 'Registered (Pending 300 ETB Subscription)',
    }).catch(() => {
      // Non-blocking notification
    });

    await refreshUserData();
    setPendingVerification(false);
    setRegisteredCode(profile.studentCode);
    toast(
      'Registration confirmed',
      `Student ID ${profile.studentCode} created. Your email is verified.`,
      'success',
    );
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateProfile(cred.user, { displayName: fullName.trim() });

      if (!cred.user.emailVerified) {
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // Ignore verification rate limits
        }
        setPendingVerification(true);
        toast(
          'Verify your email',
          `A verification link was sent to ${email.trim()}. Verify your inbox to complete registration.`,
          'info',
        );
        return;
      }

      await finalizeVerifiedStudentProfile(cred.user.uid, cred.user.email || email.trim());
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setError(
          'Email/Password sign-up is not yet enabled in Firebase Console (Authentication > Sign-in method). You can use "Continue with Google" below immediately, or enable Email/Password in Firebase Console.',
        );
      } else if (code === 'auth/email-already-in-use') {
        setError('An account with this email already exists. Please sign in instead.');
      } else {
        setError(err instanceof Error ? err.message : 'Registration failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCheckVerificationAndComplete = async () => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      setError('Your session expired. Please sign in again.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await currentUser.reload();
      if (!currentUser.emailVerified) {
        setError(
          `Your email (${currentUser.email}) is not verified yet. Please click the verification link in your inbox and try again.`,
        );
        return;
      }
      await finalizeVerifiedStudentProfile(currentUser.uid, currentUser.email || email.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete student profile.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    setError(null);
    try {
      await sendEmailVerification(currentUser);
      toast('Verification email resent', `Check ${currentUser.email} inbox.`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend verification email.');
    }
  };

  const handleGoogleRegister = async () => {
    setError(null);
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      const cred = await signInWithPopup(auth, provider);
      const existing = await getStudentProfile(cred.user.uid);
      if (!existing) {
        const dept = departments.find((d) => d.id === departmentId) || departments[0];
        const profile = await createStudentProfile({
          uid: cred.user.uid,
          fullName: fullName.trim() || cred.user.displayName || 'Student Candidate',
          email: cred.user.email || '',
          phone: phone.trim() || '0900000000',
          university,
          college,
          departmentId: dept.id,
          departmentName: dept.name,
          graduationYear,
        });
        await sendNotificationEmail('student_registered', {
          studentName: profile.fullName,
          studentEmail: profile.email,
          studentCode: profile.studentCode,
          university: profile.university,
          departmentName: profile.departmentName,
          status: 'Registered via Google (Pending 300 ETB Subscription)',
        }).catch(() => {});
      }
      await refreshUserData();
      navigate('payments');
      toast('Signed in with Google', 'Complete your 300 ETB department subscription.', 'success');
    } catch (err: any) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  if (pendingVerification) {
    return (
      <div className="max-w-xl mx-auto px-4 py-14">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-5">
          <div className="flex items-center gap-3 text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="w-6 h-6" />
            <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
              Verify Your Email Address
            </h1>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Your Firebase login was created and a verification link was sent to{' '}
            <strong>{email.trim()}</strong>. Click the link in your inbox, then press the button
            below to finish creating your <strong>{selectedDeptObj?.name}</strong> student profile.
          </p>
          {error && (
            <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg text-sm text-rose-900 dark:text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              disabled={loading}
              onClick={handleCheckVerificationAndComplete}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg disabled:opacity-50 cursor-pointer"
            >
              {loading ? 'Checking Verification...' : 'I Verified My Email — Complete Profile'}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={handleResendVerification}
              className="px-5 py-2.5 text-sm font-semibold border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Resend Verification Email
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (registeredCode) {
    return (
      <div className="max-w-xl mx-auto px-4 py-14">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-5">
          <div className="flex items-center gap-3 text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="w-6 h-6" />
            <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
              Registration Successful
            </h1>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Your ETHIO EXIT PREP account has been created for{' '}
            <strong>{selectedDeptObj.name}</strong> and your email <strong>{email}</strong> is
            verified.
          </p>
          <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg text-sm space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400">Unique Student ID</div>
            <div className="font-mono-tabular font-bold text-lg text-slate-900 dark:text-white">
              {registeredCode}
            </div>
          </div>
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate('payments')}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer"
            >
              Proceed to 300 ETB Subscription
            </button>
            <button
              type="button"
              onClick={() => navigate('dashboard')}
              className="px-5 py-2.5 text-sm font-semibold border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Go to Student Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-6">
      <div className="space-y-2">
        <div className="text-xs font-medium text-emerald-800 dark:text-emerald-400">
          Student Enrollment · Strict Department Binding
        </div>
        <h1 className="text-3xl font-display font-bold text-slate-900 dark:text-white">
          Create Your Student Account
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Your selected department determines which materials and mock examinations your 300 ETB
          subscription unlocks.
        </p>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 space-y-6">
        {error && (
          <div className="p-4 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg text-sm text-rose-900 dark:text-rose-200 flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleRegister} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                1. Full Name
              </label>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g., Abebe Bikila Tadesse"
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                2. Email Address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@university.edu.et"
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                3. Phone Number
              </label>
              <input
                required
                minLength={7}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+251 9XX XXX XXX"
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                4. Ethiopian University
              </label>
              <select
                value={university}
                onChange={(e) => setUniversity(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {ETHIOPIAN_UNIVERSITIES.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                5. College or Faculty
              </label>
              <select
                value={college}
                onChange={(e) => setCollege(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {ETHIOPIAN_COLLEGES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                6. Academic Department
              </label>
              <select
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                7. Graduation Year
              </label>
              <select
                value={graduationYear}
                onChange={(e) => setGraduationYear(Number(e.target.value))}
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {[2025, 2026, 2027, 2028, 2029, 2030].map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                8. Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                9. Confirm Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg disabled:opacity-50 cursor-pointer"
          >
            {loading ? 'Creating Student Account...' : 'Register Student Account'}
          </button>
        </form>

        <div className="relative flex items-center justify-center">
          <div className="border-t border-slate-200 dark:border-slate-800 w-full" />
          <span className="px-3 text-xs text-slate-400 bg-white dark:bg-slate-900 shrink-0">
            or register quickly with Google
          </span>
          <div className="border-t border-slate-200 dark:border-slate-800 w-full" />
        </div>

        <button
          type="button"
          onClick={handleGoogleRegister}
          disabled={loading}
          className="w-full py-2.5 px-4 text-sm font-semibold border border-slate-300 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          Continue with Google ({selectedDeptObj?.name})
        </button>

        <div className="text-center text-xs text-slate-500 dark:text-slate-400">
          Already have an account?{' '}
          <button
            type="button"
            onClick={() => navigate('login')}
            className="text-emerald-800 dark:text-emerald-400 font-semibold hover:underline cursor-pointer"
          >
            Sign In
          </button>
        </div>
      </div>
    </div>
  );
};

export const LoginPage: React.FC = () => {
  const { navigate, toast, refreshUserData } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetMode, setResetMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      await refreshUserData();
      navigate('dashboard');
      toast('Signed in', 'Welcome back to ETHIO EXIT PREP.', 'success');
    } catch (err: any) {
      if (err?.code === 'auth/operation-not-allowed') {
        setError(
          'Email/Password login is not enabled in Firebase Console yet. Use "Sign in with Google" below.',
        );
      } else {
        setError(err instanceof Error ? err.message : 'Invalid email or password.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
      await refreshUserData();
      navigate('dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setMessage(
        `Password reset instructions have been sent to ${email.trim()}. Check your inbox to choose a new password.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send password reset email.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-14">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            {resetMode ? 'Reset Password' : 'Student Sign In'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {resetMode
              ? 'Enter your registered email address to receive a secure password reset link.'
              : 'Access your department study library, mock exams, and progress analytics.'}
          </p>
        </div>

        {error && (
          <div className="p-3.5 text-sm bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg text-rose-900 dark:text-rose-200">
            {error}
          </div>
        )}
        {message && (
          <div className="p-3.5 text-sm bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg text-emerald-900 dark:text-emerald-200">
            {message}
          </div>
        )}

        {resetMode ? (
          <form onSubmit={handleResetPassword} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Registered Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer"
            >
              {loading ? 'Sending...' : 'Send Reset Link'}
            </button>
            <button
              type="button"
              onClick={() => setResetMode(false)}
              className="w-full text-xs text-slate-500 hover:underline cursor-pointer"
            >
              Back to Sign In
            </button>
          </form>
        ) : (
          <>
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setResetMode(true)}
                    className="text-xs text-emerald-800 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer"
              >
                {loading ? 'Signing In...' : 'Sign In'}
              </button>
            </form>

            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={loading}
              className="w-full py-2.5 px-4 text-sm font-semibold border border-slate-300 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Sign In with Google
            </button>

            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => navigate('register')}
                className="text-emerald-800 dark:text-emerald-400 font-semibold hover:underline cursor-pointer"
              >
                Create Student Account
              </button>
              <button
                type="button"
                onClick={() => navigate('admin-login')}
                className="hover:underline cursor-pointer"
              >
                Administrator Login
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

const AUTHORIZED_ADMIN_EMAILS = [
  'serekebirhan19@gmail.com',
  'esayashailu1221@gmail.com',
];

export const AdminLoginPage: React.FC = () => {
  const { navigate, refreshUserData, toast } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const verifyAuthorizedAdminUser = async (firebaseUser: NonNullable<typeof auth.currentUser>) => {
    const emailLower = firebaseUser.email?.toLowerCase() || '';
    const isAllowedEmail = AUTHORIZED_ADMIN_EMAILS.includes(emailLower);
    if (!isAllowedEmail) {
      return false;
    }

    if (!firebaseUser.emailVerified) {
      try {
        await sendEmailVerification(firebaseUser);
      } catch {
        // Ignore rate limits
      }
      throw new Error(
        `Your administrator email (${firebaseUser.email}) is not verified yet. A verification link has been sent to your inbox — verify your email and sign in again.`,
      );
    }

    const tokenResult = await firebaseUser.getIdTokenResult(true).catch(() => null);
    if (tokenResult?.claims?.admin !== true) {
      try {
        await provisionSelfAdminOnServer();
        await firebaseUser.getIdToken(true);
      } catch {
        // Firestore & Storage rules also enforce verified allowlisted admin emails directly
      }
    }

    await refreshUserData();
    return true;
  };

  const handleGoogleAdmin = async () => {
    setError(null);
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      const cred = await signInWithPopup(auth, provider);
      const ok = await verifyAuthorizedAdminUser(cred.user);
      if (ok) {
        navigate('admin');
        toast('Administrator authenticated', 'Welcome to the ETHIO EXIT PREP Admin Console.', 'success');
      } else {
        setError(
          'This account is not authorized as a platform administrator (serekebirhan19@gmail.com or esayashailu1221@gmail.com).',
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      const ok = await verifyAuthorizedAdminUser(cred.user);
      if (ok) {
        navigate('admin');
        toast('Administrator authenticated', 'Welcome to the ETHIO EXIT PREP Admin Console.', 'success');
      } else {
        setError('Unauthorized administrator account.');
      }
    } catch (err: any) {
      setError(
        err?.code === 'auth/operation-not-allowed'
          ? 'Email/Password sign-in is not enabled in Firebase Console yet, or use "Sign In with Google" above.'
          : err instanceof Error
          ? err.message
          : 'Login failed.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-14">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-3">
          <ShieldCheck className="w-6 h-6 text-emerald-800 dark:text-emerald-400" />
          <div>
            <h1 className="text-xl font-display font-bold text-slate-900 dark:text-white">
              Administrator Portal
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Restricted to verified administrators (serekebirhan19@gmail.com & esayashailu1221@gmail.com)
            </p>
          </div>
        </div>

        {error && (
          <div className="p-3.5 text-sm bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg text-rose-900 dark:text-rose-200">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={handleGoogleAdmin}
          disabled={loading}
          className="w-full py-3 px-4 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer"
        >
          Sign In with Google (Authorized Admin)
        </button>

        <form onSubmit={handlePasswordAdmin} className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5" />
            <span>Or Sign In with Verified Admin Email & Password</span>
          </div>
          <input
            type="email"
            required
            placeholder="serekebirhan19@gmail.com or esayashailu1221@gmail.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
          />
          <input
            type="password"
            required
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
          />
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2 px-4 text-sm font-semibold border border-slate-300 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Sign In with Password
          </button>
        </form>
      </div>
    </div>
  );
};

export const CompleteProfileView: React.FC = () => {
  const { user, departments, refreshUserData, toast } = useApp();
  const [fullName, setFullName] = useState(user?.displayName || '');
  const [phone, setPhone] = useState('');
  const [university, setUniversity] = useState(ETHIOPIAN_UNIVERSITIES[0]);
  const [college, setCollege] = useState(ETHIOPIAN_COLLEGES[0]);
  const [departmentId, setDepartmentId] = useState(departments[0]?.id || 'economics');
  const [graduationYear, setGraduationYear] = useState(2026);
  const [loading, setLoading] = useState(false);

  if (!user) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const dept = departments.find((d) => d.id === departmentId) || departments[0];
      const profile = await createStudentProfile({
        uid: user.uid,
        fullName,
        email: user.email || '',
        phone,
        university,
        college,
        departmentId: dept.id,
        departmentName: dept.name,
        graduationYear,
      });
      await sendNotificationEmail('student_registered', {
        studentName: profile.fullName,
        studentEmail: profile.email,
        studentCode: profile.studentCode,
        university: profile.university,
        departmentName: profile.departmentName,
        status: 'Registered (Pending 300 ETB Subscription)',
      });
      await refreshUserData();
      toast('Profile completed', `Welcome ${profile.fullName}!`, 'success');
    } catch (err) {
      toast('Error', err instanceof Error ? err.message : 'Unable to save profile', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto px-4 py-12">
      <form
        onSubmit={handleSave}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-4"
      >
        <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
          Complete Your Academic Registration
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Select your Ethiopian university and academic department to continue.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Full Name</label>
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Phone Number</label>
            <input
              required
              minLength={7}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+251 9XX XXX XXX"
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">University</label>
            <select
              value={university}
              onChange={(e) => setUniversity(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              {ETHIOPIAN_UNIVERSITIES.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">College / Faculty</label>
            <select
              value={college}
              onChange={(e) => setCollege(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              {ETHIOPIAN_COLLEGES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Department</label>
            <select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Graduation Year</label>
            <select
              value={graduationYear}
              onChange={(e) => setGraduationYear(Number(e.target.value))}
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              {[2025, 2026, 2027, 2028, 2029, 2030].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        </div>
        <button
          type="submit"
          disabled={loading}
          className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer"
        >
          {loading ? 'Saving Profile...' : 'Save Academic Profile'}
        </button>
      </form>
    </div>
  );
};
