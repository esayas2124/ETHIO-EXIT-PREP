import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  HelpCircle,
  Lock,
  Send,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { StudyMaterial } from '../types';
import { loadDepartmentMaterials } from '../services/firestoreService';
import { callAiStudyAssistant } from '../services/apiClient';

interface GeneratedPracticeQ {
  questionText: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  distractorRationales: string[];
  relatedConcepts: string[];
}

export const AiAssistantPage: React.FC = () => {
  const { user, student, departments, attempts, navigate, toast } = useApp();
  const [mode, setMode] = useState<'ask' | 'generate_questions' | 'summarize' | 'revision_plan'>(
    'ask',
  );
  const [materials, setMaterials] = useState<StudyMaterial[]>([]);
  const [selectedSubject, setSelectedSubject] = useState('');
  const [selectedMaterialId, setSelectedMaterialId] = useState('');
  const [prompt, setPrompt] = useState('');
  const [customNotes, setCustomNotes] = useState('');
  const [loading, setLoading] = useState(false);

  const [chatReply, setChatReply] = useState<string | null>(null);
  const [generatedQs, setGeneratedQs] = useState<GeneratedPracticeQ[]>([]);
  const [pickedChoices, setPickedChoices] = useState<Record<number, number>>({});
  const [checkedQs, setCheckedQs] = useState<Record<number, boolean>>({});

  const isActive =
    Boolean(student) &&
    student?.subscriptionStatus === 'active' &&
    Boolean(student?.subscribedDepartmentId);

  const dept = departments.find((d) => d.id === student?.subscribedDepartmentId);

  useEffect(() => {
    if (dept && !selectedSubject) {
      setSelectedSubject(dept.coreCourses[0] || dept.name);
    }
  }, [dept, selectedSubject]);

  useEffect(() => {
    if (isActive && student?.subscribedDepartmentId) {
      loadDepartmentMaterials(student.subscribedDepartmentId)
        .then(setMaterials)
        .catch(() => {});
    }
  }, [isActive, student?.subscribedDepartmentId]);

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

  if (!isActive || !student.subscribedDepartmentId) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-14">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
          <Lock className="w-8 h-8 text-amber-600 mx-auto" />
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            AI Study Assistant Locked
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            The department-scoped AI Study Assistant unlocks once your 300 ETB subscription for{' '}
            <strong>{student.departmentName}</strong> is approved.
          </p>
          <button
            type="button"
            onClick={() => navigate('payments')}
            className="px-6 py-2.5 text-sm font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer"
          >
            Go to Subscription Page
          </button>
        </div>
      </div>
    );
  }

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setChatReply(null);
    setGeneratedQs([]);
    setPickedChoices({});
    setCheckedQs({});

    try {
      const selectedMat = materials.find((m) => m.id === selectedMaterialId);
      const examStats =
        attempts.length > 0
          ? `Completed ${attempts.length} exams with average ${(
              attempts.reduce((a, b) => a + b.scorePercent, 0) / attempts.length
            ).toFixed(1)}%.`
          : 'No mock exams completed yet.';

      const data = await callAiStudyAssistant({
        mode,
        departmentId: student.subscribedDepartmentId!,
        departmentName: student.subscribedDepartmentName || student.departmentName,
        subject: selectedSubject,
        prompt:
          mode === 'summarize' && selectedMat
            ? selectedMat.title
            : prompt || `Help me prepare for ${selectedSubject}`,
        materialContent:
          mode === 'summarize'
            ? selectedMat
              ? selectedMat.contentBody
              : customNotes
            : undefined,
        examStats: mode === 'revision_plan' ? examStats : undefined,
      });

      if (mode === 'generate_questions' && Array.isArray(data.questions)) {
        setGeneratedQs(data.questions);
      } else {
        setChatReply(data.reply || 'No response received.');
      }
    } catch (err) {
      toast('AI Assistant Error', err instanceof Error ? err.message : 'Request failed', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="space-y-1">
        <div className="text-xs font-medium text-emerald-800 dark:text-emerald-400">
          Department-Scoped AI Tutor · {student.subscribedDepartmentName}
        </div>
        <h1 className="text-3xl font-display font-bold text-slate-900 dark:text-white">
          AI Study Assistant
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Ask conceptual questions, summarize notes, create a personalized revision plan, or
          generate labeled AI model practice questions exclusively for{' '}
          {student.subscribedDepartmentName}.
        </p>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-fit">
        {[
          { id: 'ask', label: 'Ask Tutor', icon: <HelpCircle className="w-3.5 h-3.5" /> },
          {
            id: 'generate_questions',
            label: 'Generate Practice MCQs',
            icon: <Sparkles className="w-3.5 h-3.5" />,
          },
          { id: 'summarize', label: 'Summarize Material', icon: <BookOpen className="w-3.5 h-3.5" /> },
          { id: 'revision_plan', label: 'Revision Plan', icon: <Calendar className="w-3.5 h-3.5" /> },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setMode(t.id as any);
              setChatReply(null);
              setGeneratedQs([]);
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              mode === t.id
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* Prompt Form */}
      <form
        onSubmit={handleRun}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Course / Subject Focus</label>
            <select
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              {(dept?.coreCourses || [student.departmentName]).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          {mode === 'summarize' && (
            <div>
              <label className="block text-xs font-medium mb-1">
                Select Department Study Material (Optional)
              </label>
              <select
                value={selectedMaterialId}
                onChange={(e) => setSelectedMaterialId(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="">Paste custom notes below</option>
                {materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {mode === 'summarize' && !selectedMaterialId && (
          <div>
            <label className="block text-xs font-medium mb-1">Paste Lecture Notes to Summarize</label>
            <textarea
              required
              rows={4}
              value={customNotes}
              onChange={(e) => setCustomNotes(e.target.value)}
              placeholder="Paste your department lecture notes or chapter text here..."
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
        )}

        <div>
          <label className="block text-xs font-medium mb-1">
            {mode === 'ask'
              ? 'Your Concept or Exit Exam Question'
              : mode === 'generate_questions'
              ? 'Topic to Generate 3 AI Model Questions On'
              : mode === 'revision_plan'
              ? 'How many weeks until your exam & daily study hours?'
              : 'Summary Focus (e.g., formulas & key definitions)'}
          </label>
          <textarea
            required={mode !== 'summarize' || !selectedMaterialId}
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={
              mode === 'ask'
                ? 'Explain step by step...'
                : mode === 'generate_questions'
                ? 'e.g., Monetary policy transmission and IS-LM shifts'
                : mode === 'revision_plan'
                ? 'e.g., 6 weeks remaining, 3 hours per evening, weak in Econometrics'
                : 'Highlight core exam concepts and likely traps'
            }
            className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg disabled:opacity-50 cursor-pointer"
        >
          <Send className="w-4 h-4" />
          <span>{loading ? 'Generating Response...' : 'Run AI Study Assistant'}</span>
        </button>
      </form>

      {/* Output: Prose Tutor / Summary / Plan */}
      {chatReply && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
          <div className="text-xs font-medium text-emerald-800 dark:text-emerald-400">
            AI Study Tutor Response · {student.subscribedDepartmentName}
          </div>
          <div className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
            {chatReply}
          </div>
        </div>
      )}

      {/* Output: AI-Generated Model Questions */}
      {generatedQs.length > 0 && (
        <div className="space-y-4">
          <div className="text-xs font-medium text-amber-800 dark:text-amber-400">
            AI-Generated Model Questions (Original Practice Material — Not Official Past MoE Papers)
          </div>
          {generatedQs.map((q, qIdx) => {
            const picked = pickedChoices[qIdx];
            const isChecked = checkedQs[qIdx];
            return (
              <div
                key={qIdx}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
              >
                <div className="text-xs text-slate-500">
                  AI Model Question {qIdx + 1} · {selectedSubject}
                </div>
                <p className="text-base font-medium text-slate-900 dark:text-white">
                  {q.questionText}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
                  {q.options.map((opt, oIdx) => {
                    const isRight = oIdx === q.correctIndex;
                    const isPicked = picked === oIdx;
                    return (
                      <button
                        key={oIdx}
                        type="button"
                        onClick={() => {
                          if (!isChecked) setPickedChoices((p) => ({ ...p, [qIdx]: oIdx }));
                        }}
                        className={`p-3 text-left border rounded-lg flex items-start gap-2 cursor-pointer ${
                          isChecked && isRight
                            ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40'
                            : isChecked && isPicked
                            ? 'border-rose-500 bg-rose-50/70 dark:bg-rose-950/40'
                            : isPicked
                            ? 'border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <span className="font-mono-tabular font-semibold">
                          {String.fromCharCode(65 + oIdx)}.
                        </span>
                        <span className="flex-1">{opt}</span>
                        {isChecked && isRight && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                        {isChecked && isPicked && !isRight && <XCircle className="w-4 h-4 text-rose-600 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  disabled={picked === undefined || isChecked}
                  onClick={() => setCheckedQs((c) => ({ ...c, [qIdx]: true }))}
                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-800 rounded-lg disabled:opacity-40 cursor-pointer"
                >
                  Check Answer
                </button>
                {isChecked && (
                  <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-lg text-xs space-y-1.5 text-slate-700 dark:text-slate-300">
                    <div>
                      <strong>Explanation:</strong> {q.explanation}
                    </div>
                    {q.distractorRationales?.map((r, rIdx) => (
                      <div key={rIdx}>
                        <span className="font-mono-tabular font-semibold">
                          {String.fromCharCode(65 + rIdx)}:
                        </span>{' '}
                        {r}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
