import React, { useEffect, useState } from 'react';
import {
  Award,
  Bell,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Flame,
  Lock,
  MailCheck,
  Sparkles,
} from 'lucide-react';
import { sendEmailVerification } from 'firebase/auth';
import { useApp } from '../context/AppContext';
import { ScoreTrendChart, SubjectAccuracyBars } from '../components/Charts';
import {
  loadDepartmentMaterials,
  loadDepartmentQuestions,
  loadStudentDeptChangeRequests,
  markNotificationRead,
  submitDepartmentChangeRequest,
  updateStudentPreferences,
} from '../services/firestoreService';
import {
  DepartmentChangeRequest,
  ExamQuestion,
  PracticeCheckResult,
  StudyMaterial,
} from '../types';
import {
  checkPracticeAnswerOnServer,
  sendNotificationEmail,
  syncLeaderboardOnServer,
} from '../services/apiClient';
import { CompleteProfileView } from './AuthPages';

export const StudentDashboardPage: React.FC = () => {
  const { user, student, isAdmin, attempts, announcements, notifications, navigate, toast } =
    useApp();
  const [materials, setMaterials] = useState<StudyMaterial[]>([]);
  const [dailyQuestion, setDailyQuestion] = useState<ExamQuestion | null>(null);
  const [dailyChoice, setDailyChoice] = useState<number | null>(null);
  const [dailyChecking, setDailyChecking] = useState(false);
  const [dailyFeedback, setDailyFeedback] = useState<PracticeCheckResult | null>(null);
  const [showCert, setShowCert] = useState(false);

  useEffect(() => {
    if (!student || student.subscriptionStatus !== 'active' || !student.subscribedDepartmentId) {
      return;
    }
    const deptId = student.subscribedDepartmentId;
    Promise.all([loadDepartmentMaterials(deptId), loadDepartmentQuestions(deptId)])
      .then(([mats, qs]) => {
        setMaterials(mats.slice(0, 4));
        if (qs.length > 0) {
          const dayIdx = new Date().getDate() % qs.length;
          setDailyQuestion(qs[dayIdx]);
        }
      })
      .catch(() => {
        // Handled by subscription gate
      });
  }, [student]);

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-14 text-center space-y-4">
        <h1 className="text-2xl font-display font-bold">Sign In Required</h1>
        <button
          type="button"
          onClick={() => navigate('login')}
          className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer"
        >
          Go to Sign In
        </button>
      </div>
    );
  }

  if (isAdmin && !student) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-14 text-center space-y-4">
        <h1 className="text-2xl font-display font-bold">Administrator Session Active</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          You are signed in with the administrator account ({user.email}).
        </p>
        <button
          type="button"
          onClick={() => navigate('admin')}
          className="px-6 py-2.5 text-sm font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer"
        >
          Open Administrator Dashboard
        </button>
      </div>
    );
  }

  if (!student) {
    return <CompleteProfileView />;
  }

  const isActive = student.subscriptionStatus === 'active' && Boolean(student.subscribedDepartmentId);
  const totalQuestionsAttempted = attempts.reduce((acc, a) => acc + a.totalQuestions, 0);
  const totalCorrect = attempts.reduce((acc, a) => acc + a.correctCount, 0);
  const totalIncorrect = attempts.reduce((acc, a) => acc + a.incorrectCount, 0);
  const avgScore =
    attempts.length > 0
      ? attempts.reduce((acc, a) => acc + a.scorePercent, 0) / attempts.length
      : 0;
  const highestScore =
    attempts.length > 0 ? Math.max(...attempts.map((a) => a.scorePercent)) : 0;
  const passedExams = attempts.filter((a) => a.passed).length;
  const eligibleForCertificate = passedExams >= 2 && avgScore >= 70;

  // Subject accuracy breakdown
  const subjectMap = new Map<string, { sum: number; count: number }>();
  for (const att of attempts) {
    const subj = att.subject || att.examTitle;
    const prev = subjectMap.get(subj) || { sum: 0, count: 0 };
    subjectMap.set(subj, { sum: prev.sum + att.scorePercent, count: prev.count + 1 });
  }
  const subjectStats = Array.from(subjectMap.entries()).map(([subject, val]) => ({
    subject,
    percent: val.sum / val.count,
    count: val.count,
  }));

  const trendData = attempts
    .slice(-8)
    .map((a, idx) => ({ label: `M${idx + 1}`, score: a.scorePercent, passed: a.passed }));

  const handleResendVerification = async () => {
    try {
      await sendEmailVerification(user);
      toast('Verification email sent', `Check ${user.email} inbox.`, 'success');
    } catch (err) {
      toast('Notice', err instanceof Error ? err.message : 'Unable to resend', 'error');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      {/* Header Greeting */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
            {student.studentCode} · {student.university}
          </div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-white">
            Welcome, {student.fullName}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!user.emailVerified && (
            <button
              type="button"
              onClick={handleResendVerification}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700 rounded-lg cursor-pointer"
            >
              <MailCheck className="w-3.5 h-3.5" />
              <span>Verify Email</span>
            </button>
          )}
          {eligibleForCertificate && (
            <button
              type="button"
              onClick={() => setShowCert(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700 rounded-lg cursor-pointer"
            >
              <Award className="w-4 h-4" />
              <span>View Readiness Certificate</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate(isActive ? 'exams' : 'payments')}
            className="px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer"
          >
            {isActive ? 'Start Timed Mock Exam' : 'Activate 300 ETB Subscription'}
          </button>
        </div>
      </div>

      {/* MY SUBSCRIPTION Required Panel */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <h2 className="text-xs font-semibold tracking-wider text-slate-500 dark:text-slate-400">
            MY SUBSCRIPTION
          </h2>
          {!isActive && (
            <button
              type="button"
              onClick={() => navigate('payments')}
              className="text-xs font-semibold text-emerald-800 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              Complete Payment & Verification
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Subscribed Department</div>
            <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
              {student.subscribedDepartmentName || student.departmentName}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Subscription Fee</div>
            <div className="font-semibold font-mono-tabular text-slate-900 dark:text-white mt-0.5">
              300 ETB
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Payment Status</div>
            <div className="font-semibold text-slate-900 dark:text-white mt-0.5 capitalize">
              {student.subscriptionStatus === 'active'
                ? 'Approved'
                : student.subscriptionStatus === 'pending'
                ? 'Pending Verification'
                : student.subscriptionStatus}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Access Status</div>
            <div
              className={`font-semibold mt-0.5 ${
                isActive
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {isActive ? 'Active' : 'Inactive (Verification Required)'}
            </div>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
          <div className="text-xs text-slate-500 dark:text-slate-400">Average Exam Score</div>
          <div className="text-2xl font-display font-bold font-mono-tabular text-slate-900 dark:text-white mt-1">
            {avgScore.toFixed(1)}%
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Across {attempts.length} completed exams
          </div>
        </div>
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
          <div className="text-xs text-slate-500 dark:text-slate-400">Highest Exam Score</div>
          <div className="text-2xl font-display font-bold font-mono-tabular text-emerald-700 dark:text-emerald-400 mt-1">
            {highestScore.toFixed(1)}%
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {passedExams} exams passed
          </div>
        </div>
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
          <div className="text-xs text-slate-500 dark:text-slate-400">Questions Attempted</div>
          <div className="text-2xl font-display font-bold font-mono-tabular text-slate-900 dark:text-white mt-1">
            {totalQuestionsAttempted}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono-tabular">
            {totalCorrect} correct · {totalIncorrect} incorrect
          </div>
        </div>
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Flame className="w-3.5 h-3.5 text-amber-600" />
            <span>Study Streak</span>
          </div>
          <div className="text-2xl font-display font-bold font-mono-tabular text-slate-900 dark:text-white mt-1">
            {student.studyStreak} {student.studyStreak === 1 ? 'session' : 'sessions'}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Goal: {student.dailyGoalQuestions} questions/day
          </div>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Examination Score Progression
          </h2>
          <ScoreTrendChart scores={trendData} />
        </div>
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Course & Subject Accuracy
          </h2>
          <SubjectAccuracyBars items={subjectStats} />
        </div>
      </div>

      {/* Question of the Day & Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Question of the Day · {student.departmentName}
            </h2>
            {dailyQuestion && (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {dailyQuestion.subject}
              </span>
            )}
          </div>

          {!isActive ? (
            <div className="p-6 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Lock className="w-4 h-4 text-amber-600" />
                <span>Department Library Locked</span>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Complete your 300 ETB subscription for {student.departmentName} to unlock daily
                practice questions, full study notes, PDF downloads, and timed mock exams.
              </p>
              <button
                type="button"
                onClick={() => navigate('payments')}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer"
              >
                Go to Payment Instructions
              </button>
            </div>
          ) : dailyQuestion ? (
            <div className="space-y-4">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-100 leading-relaxed">
                {dailyQuestion.questionText}
              </p>
              <div className="space-y-2">
                {dailyQuestion.options.map((opt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      if (!dailyFeedback) setDailyChoice(idx);
                    }}
                    className={`w-full text-left px-3.5 py-2.5 text-sm border rounded-lg transition-colors cursor-pointer ${
                      dailyFeedback && idx === dailyFeedback.correctIndex
                        ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40'
                        : dailyFeedback && dailyChoice === idx
                        ? 'border-rose-500 bg-rose-50/70 dark:bg-rose-950/40'
                        : dailyChoice === idx
                        ? 'border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <span className="font-mono-tabular font-semibold mr-2">
                      {String.fromCharCode(65 + idx)}.
                    </span>
                    {opt}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={dailyChoice === null || Boolean(dailyFeedback) || dailyChecking}
                  onClick={async () => {
                    if (dailyChoice === null || !dailyQuestion) return;
                    setDailyChecking(true);
                    try {
                      const res = await checkPracticeAnswerOnServer(dailyQuestion.id, dailyChoice);
                      setDailyFeedback(res);
                    } catch (err) {
                      toast(
                        'Verification unavailable',
                        err instanceof Error ? err.message : 'Unable to check daily answer.',
                        'error',
                      );
                    } finally {
                      setDailyChecking(false);
                    }
                  }}
                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-800 rounded-lg disabled:opacity-40 cursor-pointer"
                >
                  {dailyChecking ? 'Checking...' : 'Check Daily Answer'}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('exams')}
                  className="text-xs font-medium text-emerald-800 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  Launch Full Practice Session
                </button>
              </div>
              {dailyFeedback && (
                <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-lg text-xs text-slate-700 dark:text-slate-300 leading-relaxed space-y-1">
                  <div className="font-semibold">
                    {dailyFeedback.isCorrect
                      ? 'Correct!'
                      : `Incorrect — Correct Option is ${String.fromCharCode(65 + dailyFeedback.correctIndex)}`}
                  </div>
                  <div>
                    <strong>Explanation:</strong> {dailyFeedback.explanation}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No questions added for {student.departmentName} yet. Try generating practice questions
              in the AI Study Assistant or check back soon.
            </p>
          )}
        </div>

        {/* Study Materials & Announcements */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Department Study Library
              </h2>
              <button
                type="button"
                onClick={() => navigate('materials')}
                className="text-xs font-semibold text-emerald-800 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                Open Library
              </button>
            </div>
            {materials.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isActive
                  ? 'Explore available study materials in your library.'
                  : 'Study materials unlock immediately once your 300 ETB payment is approved.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {materials.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => navigate('materials')}
                    className="w-full py-2.5 text-left hover:text-emerald-800 dark:hover:text-emerald-400 cursor-pointer"
                  >
                    <div className="text-sm font-medium truncate">{m.title}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {m.subject} · {m.category}
                    </div>
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => navigate('materials')}
                className="inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Notes & PDFs</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('ai-assistant')}
                className="inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI Tutor</span>
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Announcements & Alerts
              </h2>
              <button
                type="button"
                onClick={() => navigate('notifications')}
                className="text-xs text-emerald-800 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                View All ({notifications.length})
              </button>
            </div>
            {announcements.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No recent platform announcements.
              </p>
            ) : (
              <div className="space-y-2.5">
                {announcements
                  .filter(
                    (a) =>
                      a.departmentId === 'ALL' ||
                      (isActive && a.departmentId === student.subscribedDepartmentId),
                  )
                  .slice(0, 3)
                  .map((a) => (
                    <div
                      key={a.id}
                      className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-lg text-xs space-y-1"
                    >
                      <div className="font-semibold text-slate-900 dark:text-white">{a.title}</div>
                      <div className="text-slate-600 dark:text-slate-400">{a.message}</div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Certificate of Readiness Modal */}
      {showCert && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border-2 border-emerald-800 rounded-xl max-w-xl w-full p-8 text-center space-y-5">
            <div className="text-xs font-semibold tracking-widest text-emerald-800 dark:text-emerald-400">
              ETHIO EXIT PREP · CERTIFICATE OF READINESS
            </div>
            <h3 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
              {student.fullName}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Has successfully completed {passedExams} Exit Examination simulations in{' '}
              <strong>{student.departmentName}</strong> ({student.university}) with an average
              readiness score of <strong className="font-mono-tabular">{avgScore.toFixed(1)}%</strong>.
            </p>
            <div className="text-xs text-slate-500 font-mono-tabular">
              Student ID: {student.studentCode} · Issued {new Date().toLocaleDateString()}
            </div>
            <div className="flex justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer"
              >
                Print Certificate
              </button>
              <button
                type="button"
                onClick={() => setShowCert(false)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const NotificationsPage: React.FC = () => {
  const { notifications, announcements, student, refreshUserData } = useApp();

  const handleMarkRead = async (id: string) => {
    await markNotificationRead(id);
    await refreshUserData();
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <h1 className="text-3xl font-display font-bold text-slate-900 dark:text-white">
        Notifications & Announcements
      </h1>

      <div className="space-y-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">Account Alerts</h2>
        {notifications.length === 0 ? (
          <div className="p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-500">
            No notifications yet.
          </div>
        ) : (
          <div className="space-y-2.5">
            {notifications.map((n) => (
              <div
                key={n.id}
                className={`p-4 bg-white dark:bg-slate-900 border rounded-xl flex items-start justify-between gap-4 ${
                  n.read
                    ? 'border-slate-200 dark:border-slate-800 opacity-75'
                    : 'border-emerald-600/40 dark:border-emerald-500/40'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                    <Bell className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    <span>{n.title}</span>
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-300">{n.message}</p>
                </div>
                {!n.read && (
                  <button
                    type="button"
                    onClick={() => handleMarkRead(n.id)}
                    className="text-xs font-medium text-emerald-800 dark:text-emerald-400 hover:underline shrink-0 cursor-pointer"
                  >
                    Mark read
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Official Announcements
        </h2>
        {announcements.filter(
          (a) =>
            a.departmentId === 'ALL' ||
            (student?.subscriptionStatus === 'active' &&
              a.departmentId === student?.subscribedDepartmentId),
        ).length === 0 ? (
          <div className="p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-500">
            No active announcements.
          </div>
        ) : (
          <div className="space-y-3">
            {announcements
              .filter(
                (a) =>
                  a.departmentId === 'ALL' ||
                  (student?.subscriptionStatus === 'active' &&
                    a.departmentId === student?.subscribedDepartmentId),
              )
              .map((a) => (
                <div
                  key={a.id}
                  className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-1.5"
                >
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {a.departmentName || 'All Departments'} · Posted by {a.createdBy}
                  </div>
                  <div className="text-base font-semibold text-slate-900 dark:text-white">
                    {a.title}
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-300">{a.message}</p>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const StudentProfilePage: React.FC = () => {
  const { user, student, departments, toast } = useApp();
  const [fullName, setFullName] = useState(student?.fullName || '');
  const [phone, setPhone] = useState(student?.phone || '');
  const [dailyGoal, setDailyGoal] = useState(student?.dailyGoalQuestions || 20);
  const [leaderboardOptIn, setLeaderboardOptIn] = useState(student?.leaderboardOptIn || false);
  const [reqDeptId, setReqDeptId] = useState(departments[0]?.id || 'economics');
  const [reqReason, setReqReason] = useState('');
  const [requests, setRequests] = useState<DepartmentChangeRequest[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (student) {
      setFullName(student.fullName);
      setPhone(student.phone);
      setDailyGoal(student.dailyGoalQuestions);
      setLeaderboardOptIn(student.leaderboardOptIn);
      loadStudentDeptChangeRequests(student.uid).then(setRequests).catch(() => {});
    }
  }, [student]);

  if (!user || !student) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateStudentPreferences(student.uid, {
        fullName,
        phone,
        dailyGoalQuestions: Number(dailyGoal),
        leaderboardOptIn,
      });
      await syncLeaderboardOnServer().catch(() => {});
      toast('Profile updated', 'Your study preferences have been saved.', 'success');
    } catch (err) {
      toast('Update failed', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeptChangeRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = departments.find((d) => d.id === reqDeptId);
    if (!target || target.id === student.departmentId) {
      toast('Invalid selection', 'Please choose a different target department.', 'error');
      return;
    }
    try {
      const requestId = await submitDepartmentChangeRequest({
        student,
        requestedDepartmentId: target.id,
        requestedDepartmentName: target.name,
        reason: reqReason,
      });
      await sendNotificationEmail('department_change_request', {
        requestId,
        studentName: student.fullName,
        studentEmail: student.email,
        departmentName: student.departmentName,
        requestedDepartmentName: target.name,
        reason: reqReason,
        status: 'Department Change Request Pending Admin Review',
      });
      setReqReason('');
      const updated = await loadStudentDeptChangeRequests(student.uid);
      setRequests(updated);
      toast(
        'Request submitted',
        'Administrator will review your request. Switching requires a new 300 ETB subscription.',
        'success',
      );
    } catch (err) {
      toast('Error', err instanceof Error ? err.message : 'Unable to submit request', 'error');
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <h1 className="text-3xl font-display font-bold text-slate-900 dark:text-white">
        Student Profile & Department Settings
      </h1>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <form
          onSubmit={handleSaveProfile}
          className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <h2 className="text-base font-semibold">Account Details</h2>
            <span className="font-mono-tabular text-xs text-slate-500">{student.studentCode}</span>
          </div>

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
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Email Address</label>
              <input
                readOnly
                value={student.email}
                className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Enrolled Department (Locked)
              </label>
              <input
                readOnly
                value={student.departmentName}
                className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Daily Question Goal</label>
              <input
                type="number"
                min={5}
                max={200}
                value={dailyGoal}
                onChange={(e) => setDailyGoal(Number(e.target.value))}
                className="w-full px-3.5 py-2 text-sm font-mono-tabular bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={leaderboardOptIn}
                  onChange={(e) => setLeaderboardOptIn(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Show my first name on department leaderboard</span>
              </label>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
        </form>

        {/* Department Change Request Form */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Request Department Switch
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Departments cannot be switched directly from your profile. Submit a request for
            administrator review; accessing a new department requires a new 300 ETB subscription.
          </p>

          <form onSubmit={handleDeptChangeRequest} className="space-y-3">
            <div>
              <label className="block text-xs font-medium mb-1">Requested New Department</label>
              <select
                value={reqDeptId}
                onChange={(e) => setReqDeptId(e.target.value)}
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
              <label className="block text-xs font-medium mb-1">Reason for Switch</label>
              <textarea
                required
                minLength={10}
                rows={3}
                value={reqReason}
                onChange={(e) => setReqReason(e.target.value)}
                placeholder="Explain why you need to switch departments..."
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 px-4 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 rounded-lg cursor-pointer"
            >
              Submit Department Change Request
            </button>
          </form>

          {requests.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Your Requests
              </div>
              {requests.map((r) => (
                <div
                  key={r.id}
                  className="p-2.5 bg-slate-50 dark:bg-slate-800/60 rounded text-xs space-y-1"
                >
                  <div className="font-medium">
                    {r.currentDepartmentName} → {r.requestedDepartmentName} ({r.status})
                  </div>
                  {r.adminNote && <div className="text-slate-500">Note: {r.adminNote}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
