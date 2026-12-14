import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Lock,
  Play,
  Trophy,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  ExamAttempt,
  ExamQuestion,
  LeaderboardEntry,
  MockExam,
  PracticeCheckResult,
  QuestionDifficulty,
  ServerReviewKey,
} from '../types';
import {
  loadDepartmentLeaderboard,
  loadDepartmentMockExams,
  loadDepartmentQuestions,
  updateStudentPreferences,
} from '../services/firestoreService';
import { checkPracticeAnswerOnServer, gradeExamOnServer } from '../services/apiClient';

interface PreparedQuestion extends ExamQuestion {
  shuffledOptions: string[];
  shuffledCorrectIndex: number | null;
  optionIndexMap: number[]; // maps shuffledIdx -> originalIdx
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function prepareExamQuestions(raw: ExamQuestion[]): PreparedQuestion[] {
  return shuffleArray(raw).map((q) => {
    const indices = q.options.map((_, i) => i);
    const shuffledIdx = shuffleArray(indices);
    return {
      ...q,
      shuffledOptions: shuffledIdx.map((idx) => q.options[idx]),
      shuffledCorrectIndex:
        typeof q.correctIndex === 'number' ? shuffledIdx.indexOf(q.correctIndex) : null,
      optionIndexMap: shuffledIdx,
    };
  });
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const ExamEnginePage: React.FC = () => {
  const {
    user,
    student,
    departments,
    attempts,
    lastExamAttempt,
    setLastExamAttempt,
    navigate,
    toast,
    refreshUserData,
    setIsExamInProgress,
  } = useApp();

  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [mockExams, setMockExams] = useState<MockExam[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);

  // Configuration State
  const [selectedSubject, setSelectedSubject] = useState('All');
  const [selectedDifficulty, setSelectedDifficulty] = useState<'All' | QuestionDifficulty>('All');
  const [questionLimit, setQuestionLimit] = useState(10);
  const [examMode, setExamMode] = useState<'Timed Mock' | 'Practice Mode'>('Timed Mock');
  const [durationMinutes, setDurationMinutes] = useState(20);
  const [passThreshold, setPassThreshold] = useState(50);

  // Active Exam Session State
  const [sessionTitle, setSessionTitle] = useState('');
  const [sessionSubject, setSessionSubject] = useState('All Core Courses');
  const [sessionMockId, setSessionMockId] = useState<string | null>(null);
  const [activeQuestions, setActiveQuestions] = useState<PreparedQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [flagged, setFlagged] = useState<Record<number, boolean>>({});
  const [viewAllMode, setViewAllMode] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [totalDurationSec, setTotalDurationSec] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [practiceFeedback, setPracticeFeedback] = useState<
    Record<number, PracticeCheckResult & { shuffledCorrectIndex: number }>
  >({});
  const [checkingPracticeIdx, setCheckingPracticeIdx] = useState<number | null>(null);
  const [submittedAttempt, setSubmittedAttempt] = useState<{
    attempt: ExamAttempt;
    prepared: PreparedQuestion[];
    userAnswers: Record<number, number>;
    reviewKeys: Record<string, ServerReviewKey>;
  } | null>(null);

  const submittedLockRef = useRef(false);

  const isActive =
    Boolean(student) &&
    student?.subscriptionStatus === 'active' &&
    Boolean(student?.subscribedDepartmentId);

  const studentDept = departments.find((d) => d.id === student?.subscribedDepartmentId);

  useEffect(() => {
    if (!isActive || !student?.subscribedDepartmentId) {
      setLoading(false);
      return;
    }
    const deptId = student.subscribedDepartmentId;
    setLoading(true);
    Promise.all([
      loadDepartmentQuestions(deptId),
      loadDepartmentMockExams(deptId),
      loadDepartmentLeaderboard(deptId),
    ])
      .then(([qs, mocks, lb]) => {
        setQuestions(qs);
        setMockExams(mocks);
        setLeaderboard(lb);
        if (studentDept) setPassThreshold(studentDept.passThreshold);
      })
      .catch((err) => {
        toast('Exam access error', err instanceof Error ? err.message : 'Unable to load exams', 'error');
      })
      .finally(() => setLoading(false));
  }, [isActive, student?.subscribedDepartmentId]);

  // Countdown timer
  useEffect(() => {
    if (activeQuestions.length === 0 || submittedAttempt) return;

    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          handleSubmitExam(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [activeQuestions.length, submittedAttempt]);

  // Browser close/refresh protection during active exam
  useEffect(() => {
    const active = activeQuestions.length > 0 && !submittedAttempt;
    setIsExamInProgress(active);

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (active) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      setIsExamInProgress(false);
    };
  }, [activeQuestions.length, submittedAttempt, setIsExamInProgress]);

  const subjects = useMemo(
    () => ['All', ...Array.from(new Set(questions.map((q) => q.subject)))],
    [questions],
  );

  const startExamSession = (
    pool: ExamQuestion[],
    title: string,
    subjectLabel: string,
    mode: 'Timed Mock' | 'Practice Mode',
    mins: number,
    threshold: number,
    mockId: string | null = null,
  ) => {
    if (pool.length === 0) {
      toast('No matching questions', 'Adjust your filters or try another subject.', 'error');
      return;
    }
    const prepared = prepareExamQuestions(pool);
    submittedLockRef.current = false;
    setSubmittedAttempt(null);
    setPracticeFeedback({});
    setSessionTitle(title);
    setSessionSubject(subjectLabel);
    setSessionMockId(mockId);
    setExamMode(mode);
    setPassThreshold(threshold);
    setActiveQuestions(prepared);
    setCurrentIdx(0);
    setAnswers({});
    setFlagged({});
    const totalSec = mins * 60;
    setTotalDurationSec(totalSec);
    setSecondsLeft(totalSec);
  };

  const handleStartCustom = () => {
    const filtered = questions.filter((q) => {
      const sOk = selectedSubject === 'All' || q.subject === selectedSubject;
      const dOk = selectedDifficulty === 'All' || q.difficulty === selectedDifficulty;
      return sOk && dOk;
    });
    const chosen = shuffleArray(filtered).slice(0, questionLimit);
    startExamSession(
      chosen,
      `${student?.subscribedDepartmentName || ''} ${selectedSubject === 'All' ? 'Comprehensive' : selectedSubject} ${examMode}`,
      selectedSubject === 'All' ? 'All Core Courses' : selectedSubject,
      examMode,
      durationMinutes,
      passThreshold,
    );
  };

  const handleStartCuratedMock = (mock: MockExam) => {
    const pool =
      mock.subject === 'All Core Courses'
        ? questions
        : questions.filter((q) => q.subject === mock.subject);
    const chosen = shuffleArray(pool.length > 0 ? pool : questions).slice(0, mock.questionCount);
    startExamSession(
      chosen,
      mock.title,
      mock.subject,
      'Timed Mock',
      mock.durationMinutes,
      mock.passThresholdPercent,
      mock.id,
    );
  };

  const handleSelectOption = async (qIdx: number, optIdx: number) => {
    setAnswers((prev) => ({ ...prev, [qIdx]: optIdx }));
    if (examMode !== 'Practice Mode') return;

    const q = activeQuestions[qIdx];
    if (!q) return;
    const origIdx = q.optionIndexMap[optIdx];
    setCheckingPracticeIdx(qIdx);
    try {
      const res = await checkPracticeAnswerOnServer(q.id, origIdx);
      setPracticeFeedback((prev) => ({
        ...prev,
        [qIdx]: {
          ...res,
          shuffledCorrectIndex: q.optionIndexMap.indexOf(res.correctIndex),
        },
      }));
    } catch (err) {
      toast(
        'Practice verification unavailable',
        err instanceof Error ? err.message : 'Unable to check answer on server.',
        'error',
      );
    } finally {
      setCheckingPracticeIdx(null);
    }
  };

  const handleSubmitExam = async (autoTimeout = false) => {
    if (submittedLockRef.current || !student || activeQuestions.length === 0) return;
    submittedLockRef.current = true;
    setSubmitting(true);

    const selectedArr: number[] = activeQuestions.map((q, idx) => {
      const picked = answers[idx];
      return picked === undefined ? -1 : q.optionIndexMap[picked];
    });
    const timeSpentSeconds = Math.max(1, totalDurationSec - secondsLeft);

    try {
      const { attempt: saved, reviewKeys } = await gradeExamOnServer({
        examTitle: sessionTitle,
        subject: sessionSubject,
        mode: examMode,
        mockExamId: sessionMockId || undefined,
        passThreshold,
        timeSpentSeconds,
        questionIds: activeQuestions.map((q) => q.id),
        selectedAnswers: selectedArr,
      });

      const enrichedPrepared: PreparedQuestion[] = activeQuestions.map((q) => {
        const key = reviewKeys[q.id];
        return {
          ...q,
          correctIndex: key?.correctIndex ?? q.correctIndex,
          explanation: key?.explanation ?? q.explanation,
          distractorRationales: key?.distractorRationales ?? q.distractorRationales,
          materialReference: (key?.materialReference ?? q.materialReference) || undefined,
          shuffledCorrectIndex:
            key !== undefined ? q.optionIndexMap.indexOf(key.correctIndex) : q.shuffledCorrectIndex,
        };
      });

      setLastExamAttempt(saved);
      setSubmittedAttempt({
        attempt: saved,
        prepared: enrichedPrepared,
        userAnswers: { ...answers },
        reviewKeys,
      });
      setIsExamInProgress(false);
      await refreshUserData();
      toast(
        autoTimeout ? 'Time expired — Exam submitted' : 'Examination graded by server',
        `Score: ${saved.scorePercent.toFixed(1)}% (${saved.passed ? 'PASSED' : 'NEEDS REVIEW'})`,
        saved.passed ? 'success' : 'info',
      );
    } catch (err) {
      submittedLockRef.current = false;
      toast('Submission error', err instanceof Error ? err.message : 'Unable to grade result', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleBookmark = async (qId: string) => {
    if (!student) return;
    const current = student.bookmarkedQuestionIds || [];
    const next = current.includes(qId)
      ? current.filter((id) => id !== qId)
      : [...current, qId].slice(0, 200);
    await updateStudentPreferences(student.uid, { bookmarkedQuestionIds: next });
    toast(
      current.includes(qId) ? 'Bookmark removed' : 'Question bookmarked',
      undefined,
      'info',
    );
  };

  if (!user || !student) {
    return (
      <div className="max-w-xl mx-auto px-4 py-14 text-center space-y-4">
        <h1 className="text-2xl font-display font-bold">Sign In Required</h1>
        <button
          type="button"
          onClick={() => navigate('login')}
          className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer"
        >
          Sign In
        </button>
      </div>
    );
  }

  if (!isActive) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-14">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
          <Lock className="w-8 h-8 text-amber-600 mx-auto" />
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            Department Examinations Locked
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            An approved 300 ETB subscription for <strong>{student.departmentName}</strong> is
            required to take timed mock examinations.
          </p>
          <button
            type="button"
            onClick={() => navigate('payments')}
            className="px-6 py-2.5 text-sm font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer"
          >
            Subscribe / View Payment Status
          </button>
        </div>
      </div>
    );
  }

  // Results & Detailed Explanations View
  if (submittedAttempt) {
    const { attempt, prepared, userAnswers } = submittedAttempt;
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {attempt.departmentName} · {attempt.mode}
              </div>
              <h1 className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-white mt-0.5">
                {attempt.examTitle}
              </h1>
            </div>
            <div
              className={`px-4 py-2 rounded-lg text-sm font-semibold flex items-center gap-2 ${
                attempt.passed
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                  : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
              }`}
            >
              {attempt.passed ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
              <span>{attempt.passed ? 'PASSED' : 'BELOW THRESHOLD'}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-4 text-center">
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-lg">
              <div className="text-xs text-slate-500">Total</div>
              <div className="text-lg font-bold font-mono-tabular">{attempt.totalQuestions}</div>
            </div>
            <div className="p-3 bg-emerald-50/70 dark:bg-emerald-950/30 rounded-lg">
              <div className="text-xs text-emerald-700 dark:text-emerald-400">Correct</div>
              <div className="text-lg font-bold font-mono-tabular text-emerald-800 dark:text-emerald-300">
                {attempt.correctCount}
              </div>
            </div>
            <div className="p-3 bg-rose-50/70 dark:bg-rose-950/30 rounded-lg">
              <div className="text-xs text-rose-700 dark:text-rose-400">Incorrect</div>
              <div className="text-lg font-bold font-mono-tabular text-rose-800 dark:text-rose-300">
                {attempt.incorrectCount}
              </div>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-lg">
              <div className="text-xs text-slate-500">Unanswered</div>
              <div className="text-lg font-bold font-mono-tabular">{attempt.unansweredCount}</div>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-lg">
              <div className="text-xs text-slate-500">Score</div>
              <div className="text-lg font-bold font-mono-tabular">
                {attempt.correctCount}/{attempt.totalQuestions}
              </div>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-lg">
              <div className="text-xs text-slate-500">Percentage</div>
              <div className="text-lg font-bold font-mono-tabular">{attempt.scorePercent}%</div>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-lg">
              <div className="text-xs text-slate-500">Time Spent</div>
              <div className="text-lg font-bold font-mono-tabular">
                {formatTimer(attempt.timeSpentSeconds)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => {
                setSubmittedAttempt(null);
                setActiveQuestions([]);
              }}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer"
            >
              Take Another Examination
            </button>
            <button
              type="button"
              onClick={() => navigate('results')}
              className="px-5 py-2.5 text-sm font-semibold border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
            >
              View Full Results History
            </button>
          </div>
        </div>

        {/* Question-by-Question Review */}
        <div className="space-y-4">
          <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">
            Answer Key & Detailed Explanations
          </h2>
          {prepared.map((q, idx) => {
            const picked = userAnswers[idx];
            const reviewKey = submittedAttempt.reviewKeys[q.id];
            const shuffledCorrect =
              reviewKey !== undefined
                ? q.optionIndexMap.indexOf(reviewKey.correctIndex)
                : q.shuffledCorrectIndex;
            const isCorrect = shuffledCorrect !== null && picked === shuffledCorrect;
            const isBookmarked = (student.bookmarkedQuestionIds || []).includes(q.id);
            const rationales = reviewKey?.distractorRationales || q.distractorRationales || [];
            const explanationText = reviewKey?.explanation || q.explanation || '';
            const matRef = reviewKey?.materialReference || q.materialReference;
            return (
              <div
                key={q.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Question {idx + 1} · {q.subject} · {q.difficulty} · {q.sourceType}
                    </div>
                    <p className="text-base font-medium text-slate-900 dark:text-white">
                      {q.questionText}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleBookmark(q.id)}
                    className={`p-2 rounded-lg border cursor-pointer ${
                      isBookmarked
                        ? 'border-amber-500 text-amber-600 bg-amber-50 dark:bg-amber-950/30'
                        : 'border-slate-200 dark:border-slate-700 text-slate-400'
                    }`}
                  >
                    <Bookmark className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
                  {q.shuffledOptions.map((opt, optIdx) => {
                    const isRight = shuffledCorrect !== null && optIdx === shuffledCorrect;
                    const isPicked = optIdx === picked;
                    return (
                      <div
                        key={optIdx}
                        className={`p-3 rounded-lg border ${
                          isRight
                            ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40'
                            : isPicked
                            ? 'border-rose-500 bg-rose-50/70 dark:bg-rose-950/40'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <span className="font-mono-tabular font-semibold mr-2">
                          {String.fromCharCode(65 + optIdx)}.
                        </span>
                        {opt}
                      </div>
                    );
                  })}
                </div>

                <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-lg space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  <div>
                    <strong>Status:</strong>{' '}
                    {picked === undefined ? 'Unanswered' : isCorrect ? 'Correct' : 'Incorrect'}
                  </div>
                  <div>
                    <strong>Detailed Explanation:</strong> {explanationText}
                  </div>
                  {rationales.length > 0 && (
                    <div className="pt-1 space-y-1">
                      <strong>Option-by-Option Rationale:</strong>
                      {q.shuffledOptions.map((_, oIdx) => {
                        const origIdx = q.optionIndexMap[oIdx];
                        const rationale = rationales[origIdx];
                        if (!rationale) return null;
                        return (
                          <div key={oIdx}>
                            <span className="font-mono-tabular font-semibold">
                              {String.fromCharCode(65 + oIdx)}:
                            </span>{' '}
                            {rationale}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {q.relatedConcepts.length > 0 && (
                    <div>
                      <strong>Related Concepts:</strong> {q.relatedConcepts.join(' · ')}
                    </div>
                  )}
                  {matRef && (
                    <div>
                      <strong>Study Material Reference:</strong> {matRef}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // Active Examination Taking Interface
  if (activeQuestions.length > 0) {
    const answeredCount = Object.keys(answers).length;
    const currentQ = activeQuestions[currentIdx];
    const isBookmarked = (student.bookmarkedQuestionIds || []).includes(currentQ.id);

    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Sticky Exam Control Bar */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {student.subscribedDepartmentName} · {examMode}
            </div>
            <h1 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
              {sessionTitle}
            </h1>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setViewAllMode((v) => !v)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
            >
              {viewAllMode ? 'Single Question View' : 'Full Question View'}
            </button>
            <div
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-mono-tabular text-sm font-bold ${
                secondsLeft < 120
                  ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
              }`}
            >
              <Clock className="w-4 h-4" />
              <span>{formatTimer(secondsLeft)}</span>
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSubmitExam(false)}
              className="px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Grading...' : 'Submit Exam'}
            </button>
          </div>
        </div>

        {/* Progress bar */}
        <div className="space-y-1">
          <div className="flex justify-between text-xs text-slate-500 font-mono-tabular">
            <span>
              Answered {answeredCount} of {activeQuestions.length}
            </span>
            <span>{Math.round((answeredCount / activeQuestions.length) * 100)}% complete</span>
          </div>
          <div className="h-2 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-700 transition-all"
              style={{ width: `${(answeredCount / activeQuestions.length) * 100}%` }}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Question Stage */}
          <div className="lg:col-span-8 space-y-5">
            {viewAllMode ? (
              activeQuestions.map((q, qIdx) => (
                <div
                  key={q.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
                >
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>
                      Question {qIdx + 1} of {activeQuestions.length} · {q.subject}
                    </span>
                    <button
                      type="button"
                      onClick={() => setFlagged((f) => ({ ...f, [qIdx]: !f[qIdx] }))}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border cursor-pointer ${
                        flagged[qIdx]
                          ? 'border-amber-500 text-amber-600'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <Flag className="w-3 h-3" />
                      <span>{flagged[qIdx] ? 'Flagged' : 'Flag'}</span>
                    </button>
                  </div>
                  <p className="text-base font-medium text-slate-900 dark:text-white leading-relaxed">
                    {q.questionText}
                  </p>
                  <div className="space-y-2">
                    {q.shuffledOptions.map((opt, optIdx) => (
                      <button
                        key={optIdx}
                        type="button"
                        onClick={() => handleSelectOption(qIdx, optIdx)}
                        className={`w-full text-left p-3.5 text-sm border rounded-lg transition-colors cursor-pointer ${
                          answers[qIdx] === optIdx
                            ? 'border-emerald-700 bg-emerald-50/60 dark:bg-emerald-950/30 font-medium'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="font-mono-tabular font-semibold mr-2">
                          {String.fromCharCode(65 + optIdx)}.
                        </span>
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              ))
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    Question {currentIdx + 1} of {activeQuestions.length} · {currentQ.subject} ·{' '}
                    {currentQ.difficulty}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleBookmark(currentQ.id)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border cursor-pointer ${
                        isBookmarked
                          ? 'border-amber-500 text-amber-600'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <Bookmark className="w-3.5 h-3.5" />
                      <span>{isBookmarked ? 'Saved' : 'Bookmark'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFlagged((f) => ({ ...f, [currentIdx]: !f[currentIdx] }))}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border cursor-pointer ${
                        flagged[currentIdx]
                          ? 'border-amber-500 text-amber-600'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span>{flagged[currentIdx] ? 'Marked' : 'Mark for Review'}</span>
                    </button>
                  </div>
                </div>

                <p className="text-lg font-medium text-slate-900 dark:text-white leading-relaxed">
                  {currentQ.questionText}
                </p>

                <div className="space-y-2.5">
                  {currentQ.shuffledOptions.map((opt, optIdx) => (
                    <button
                      key={optIdx}
                      type="button"
                      onClick={() => handleSelectOption(currentIdx, optIdx)}
                      className={`w-full text-left p-4 text-sm border rounded-lg transition-colors cursor-pointer ${
                        answers[currentIdx] === optIdx
                          ? 'border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/30 font-medium'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="font-mono-tabular font-semibold mr-2.5">
                        {String.fromCharCode(65 + optIdx)}.
                      </span>
                      {opt}
                    </button>
                  ))}
                </div>

                {examMode === 'Practice Mode' && answers[currentIdx] !== undefined && (
                  <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg text-xs space-y-1.5">
                    {checkingPracticeIdx === currentIdx ? (
                      <div className="text-slate-500">Verifying answer on server...</div>
                    ) : practiceFeedback[currentIdx] ? (
                      <>
                        <div className="font-semibold">
                          {practiceFeedback[currentIdx].isCorrect
                            ? 'Correct Answer!'
                            : `Incorrect — Correct Option is ${String.fromCharCode(
                                65 + practiceFeedback[currentIdx].shuffledCorrectIndex,
                              )}`}
                        </div>
                        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                          {practiceFeedback[currentIdx].explanation}
                        </p>
                      </>
                    ) : null}
                  </div>
                )}

                <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={currentIdx === 0}
                    onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Previous</span>
                  </button>
                  <button
                    type="button"
                    disabled={currentIdx === activeQuestions.length - 1}
                    onClick={() =>
                      setCurrentIdx((i) => Math.min(activeQuestions.length - 1, i + 1))
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-800 text-white rounded-lg disabled:opacity-40 cursor-pointer"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Question Navigator Grid */}
          <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Question Navigator
            </h2>
            <div className="grid grid-cols-5 gap-2">
              {activeQuestions.map((_, idx) => {
                const isAnswered = answers[idx] !== undefined;
                const isFlagged = flagged[idx];
                const isCurrent = idx === currentIdx && !viewAllMode;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setViewAllMode(false);
                      setCurrentIdx(idx);
                    }}
                    className={`h-9 rounded-lg text-xs font-mono-tabular font-semibold border transition-colors cursor-pointer ${
                      isCurrent
                        ? 'ring-2 ring-emerald-700 border-emerald-700'
                        : isFlagged
                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-800 dark:text-amber-300'
                        : isAnswered
                        ? 'bg-emerald-800 text-white border-emerald-800'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div>Green: Answered ({answeredCount})</div>
              <div>Amber: Marked for review ({Object.values(flagged).filter(Boolean).length})</div>
              <div>Outline: Unanswered ({activeQuestions.length - answeredCount})</div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Exam Launcher & Configuration View
  const bookmarkedPool = questions.filter((q) =>
    (student.bookmarkedQuestionIds || []).includes(q.id),
  );
  const weakPool = questions.filter((q) => (student.weakQuestionIds || []).includes(q.id));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="space-y-1">
        <div className="text-xs font-medium text-emerald-800 dark:text-emerald-400">
          Department Examination Center · {student.subscribedDepartmentName}
        </div>
        <h1 className="text-3xl font-display font-bold text-slate-900 dark:text-white">
          Interactive Practice & Timed Mock Examinations
        </h1>
      </div>

      {loading ? (
        <div className="h-48 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Custom Exam Builder */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
              Configure Custom Examination
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">Course / Subject</label>
                <select
                  value={selectedSubject}
                  onChange={(e) => setSelectedSubject(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {subjects.map((s) => (
                    <option key={s} value={s}>
                      {s === 'All' ? 'All Department Courses' : s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Difficulty Level</label>
                <select
                  value={selectedDifficulty}
                  onChange={(e) => setSelectedDifficulty(e.target.value as any)}
                  className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="All">Mixed Difficulty</option>
                  <option value="Foundation">Foundation</option>
                  <option value="Intermediate">Intermediate</option>
                  <option value="Exit Exam Standard">Exit Exam Standard</option>
                  <option value="Challenging">Challenging</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Number of Questions</label>
                <select
                  value={questionLimit}
                  onChange={(e) => setQuestionLimit(Number(e.target.value))}
                  className="w-full px-3.5 py-2 text-sm font-mono-tabular bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {[5, 10, 20, 30, 50, 100].map((n) => (
                    <option key={n} value={n}>
                      Up to {n} Questions ({questions.length} in bank)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Time Limit (Minutes)</label>
                <input
                  type="number"
                  min={5}
                  max={180}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="w-full px-3.5 py-2 text-sm font-mono-tabular bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
              {(['Timed Mock', 'Practice Mode'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setExamMode(m)}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    examMode === m
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={questions.length === 0}
                onClick={handleStartCustom}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg disabled:opacity-40 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>Start {examMode}</span>
              </button>
              {bookmarkedPool.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    startExamSession(
                      bookmarkedPool,
                      'Bookmarked Questions Review',
                      'Bookmarked',
                      'Practice Mode',
                      20,
                      passThreshold,
                    )
                  }
                  className="px-4 py-2.5 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                >
                  Review Bookmarked ({bookmarkedPool.length})
                </button>
              )}
              {weakPool.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    startExamSession(
                      weakPool,
                      'Incorrect Questions Remediation',
                      'Weak Areas',
                      'Practice Mode',
                      20,
                      passThreshold,
                    )
                  }
                  className="px-4 py-2.5 text-xs font-semibold border border-amber-400 text-amber-800 dark:text-amber-300 rounded-lg cursor-pointer"
                >
                  Practice Weak Questions ({weakPool.length})
                </button>
              )}
            </div>
          </div>

          {/* Weekly Mock Exams & Leaderboard */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                Weekly & Curated Mock Exams
              </h2>
              {mockExams.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No curated mocks configured yet — use the Custom Exam builder on the left.
                </p>
              ) : (
                <div className="space-y-3">
                  {mockExams.map((m) => (
                    <div
                      key={m.id}
                      className="p-4 border border-slate-200 dark:border-slate-800 rounded-lg flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-white">
                          {m.title}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                          {m.durationMinutes} min · Pass {m.passThresholdPercent}% · {m.difficulty}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleStartCuratedMock(m)}
                        className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-800 rounded-lg shrink-0 cursor-pointer"
                      >
                        Start
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-amber-600" />
                  <span>Department Leaderboard</span>
                </h2>
                <span className="text-xs text-slate-500">Opt-in only</span>
              </div>
              {leaderboard.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Enable leaderboard visibility in your Profile to appear here after completing
                  exams.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {leaderboard.slice(0, 5).map((entry, idx) => (
                    <div key={entry.uid} className="py-2 flex items-center justify-between">
                      <div>
                        <span className="font-mono-tabular text-xs text-slate-400 mr-2">
                          #{idx + 1}
                        </span>
                        <span className="font-medium">{entry.displayName}</span>
                      </div>
                      <span className="font-mono-tabular font-semibold text-emerald-700 dark:text-emerald-400">
                        {entry.bestScorePercent.toFixed(1)}%
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const ExamResultsPage: React.FC = () => {
  const { attempts, student, navigate } = useApp();

  if (!student) {
    return (
      <div className="max-w-xl mx-auto px-4 py-14 text-center">
        <button
          type="button"
          onClick={() => navigate('login')}
          className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer"
        >
          Sign In to View Results
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-display font-bold text-slate-900 dark:text-white">
            Examination Results History
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Performance record for {student.fullName} · {student.departmentName}
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('exams')}
          className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer self-start"
        >
          Take New Exam
        </button>
      </div>

      {attempts.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
          <AlertTriangle className="w-7 h-7 text-slate-400 mx-auto" />
          <p className="text-sm text-slate-500">
            No examination attempts recorded yet. Start a mock exam to see detailed analytics here.
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 pr-4">Examination</th>
                <th className="py-2.5 pr-4">Mode</th>
                <th className="py-2.5 pr-4">Questions</th>
                <th className="py-2.5 pr-4">Correct</th>
                <th className="py-2.5 pr-4">Score</th>
                <th className="py-2.5 pr-4">Time</th>
                <th className="py-2.5">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {attempts.map((a) => (
                <tr key={a.id}>
                  <td className="py-3 pr-4 font-medium">{a.examTitle}</td>
                  <td className="py-3 pr-4 text-xs">{a.mode}</td>
                  <td className="py-3 pr-4 font-mono-tabular">{a.totalQuestions}</td>
                  <td className="py-3 pr-4 font-mono-tabular">{a.correctCount}</td>
                  <td className="py-3 pr-4 font-mono-tabular font-semibold">{a.scorePercent}%</td>
                  <td className="py-3 pr-4 font-mono-tabular">{formatTimer(a.timeSpentSeconds)}</td>
                  <td className="py-3 font-semibold">
                    {a.passed ? (
                      <span className="text-emerald-700 dark:text-emerald-400">Passed</span>
                    ) : (
                      <span className="text-rose-600 dark:text-rose-400">Below {a.passThreshold}%</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
