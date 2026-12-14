import React, { useEffect, useState } from 'react';
import { BookOpen, Download, FileText, Lock, Search, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { StudyMaterial } from '../types';
import { loadDepartmentMaterials } from '../services/firestoreService';
import { downloadStudyMaterialPdf } from '../services/apiClient';

const CATEGORIES = [
  'All',
  'Previous Exit Exam',
  'Model Exam',
  'Course Review',
  'Chapter Notes',
  'PDF Study Material',
  'Practice Questions',
  'Mock Exit Exam',
  'Answer Key',
  'Detailed Explanations',
  'Concepts & Definitions',
];

export const StudyMaterialsPage: React.FC = () => {
  const { user, student, navigate, toast } = useApp();
  const [materials, setMaterials] = useState<StudyMaterial[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [subjectFilter, setSubjectFilter] = useState('All');
  const [activeMaterial, setActiveMaterial] = useState<StudyMaterial | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const isActive =
    Boolean(student) &&
    student?.subscriptionStatus === 'active' &&
    Boolean(student?.subscribedDepartmentId);

  useEffect(() => {
    if (!isActive || !student?.subscribedDepartmentId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    loadDepartmentMaterials(student.subscribedDepartmentId)
      .then(setMaterials)
      .catch((err) => {
        toast('Access denied', err instanceof Error ? err.message : 'Unable to load library', 'error');
      })
      .finally(() => setLoading(false));
  }, [isActive, student?.subscribedDepartmentId, toast]);

  if (!user || !student) {
    return (
      <div className="max-w-xl mx-auto px-4 py-14 text-center space-y-4">
        <h1 className="text-2xl font-display font-bold">Student Account Required</h1>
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
            {student.departmentName} Study Library Locked
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Only verified active subscribers for <strong>{student.departmentName}</strong> can
            access department study notes, past exam guides, and downloadable PDFs. Current status:{' '}
            <strong className="capitalize">{student.subscriptionStatus}</strong>.
          </p>
          <button
            type="button"
            onClick={() => navigate('payments')}
            className="px-6 py-2.5 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer"
          >
            Subscribe for 300 ETB / View Payment Status
          </button>
        </div>
      </div>
    );
  }

  const subjects = ['All', ...Array.from(new Set(materials.map((m) => m.subject)))];

  const filtered = materials.filter((m) => {
    const matchSearch =
      m.title.toLowerCase().includes(search.toLowerCase()) ||
      m.description.toLowerCase().includes(search.toLowerCase()) ||
      m.subject.toLowerCase().includes(search.toLowerCase());
    const matchCat = category === 'All' || m.category === category;
    const matchSubj = subjectFilter === 'All' || m.subject === subjectFilter;
    return matchSearch && matchCat && matchSubj;
  });

  const handleDownloadPdf = async (mat: StudyMaterial) => {
    setDownloadingId(mat.id);
    try {
      await downloadStudyMaterialPdf(mat.id, mat.title, mat.fileUrl);
      toast('PDF downloaded', `${mat.title} saved as PDF.`, 'success');
    } catch (err) {
      toast('Download error', err instanceof Error ? err.message : 'Unable to download', 'error');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-medium text-emerald-800 dark:text-emerald-400">
            Authorized Department Library · {student.subscribedDepartmentName}
          </div>
          <h1 className="text-3xl font-display font-bold text-slate-900 dark:text-white">
            Study Materials & Course Notes
          </h1>
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
          {filtered.length} resources available
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search notes, topics, or concepts..."
            className="w-full pl-10 pr-4 py-2.5 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>
        <select
          value={subjectFilter}
          onChange={(e) => setSubjectFilter(e.target.value)}
          className="px-3.5 py-2.5 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
        >
          {subjects.map((s) => (
            <option key={s} value={s}>
              {s === 'All' ? 'All Subjects' : s}
            </option>
          ))}
        </select>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="px-3.5 py-2.5 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c === 'All' ? 'All Material Types' : c}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-44 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
          <BookOpen className="w-7 h-7 text-slate-400 mx-auto" />
          <p className="text-sm text-slate-600 dark:text-slate-400">
            No study materials matched your filters for {student.subscribedDepartmentName}.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filtered.map((mat) => (
            <div
              key={mat.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>{mat.subject}</span>
                  <span aria-hidden="true">·</span>
                  <span>{mat.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{mat.sourceType}</span>
                </div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{mat.title}</h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  {mat.description}
                </p>
                {mat.keyConcepts.length > 0 && (
                  <div className="text-xs text-slate-500 dark:text-slate-400 pt-1">
                    Key concepts: {mat.keyConcepts.slice(0, 4).join(' · ')}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setActiveMaterial(mat)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Read Study Notes</span>
                </button>
                <button
                  type="button"
                  disabled={downloadingId === mat.id}
                  onClick={() => handleDownloadPdf(mat)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{downloadingId === mat.id ? 'Preparing PDF...' : 'Download PDF'}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Study Reader Modal */}
      {activeMaterial && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-3xl w-full max-h-[88vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
              <div>
                <div className="text-xs text-emerald-800 dark:text-emerald-400 font-medium">
                  {activeMaterial.departmentName} · {activeMaterial.subject} ·{' '}
                  {activeMaterial.sourceType}
                </div>
                <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white mt-0.5">
                  {activeMaterial.title}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close reader"
                onClick={() => setActiveMaterial(null)}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6 text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
              <div className="whitespace-pre-line">{activeMaterial.contentBody}</div>

              {activeMaterial.keyConcepts.length > 0 && (
                <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg space-y-2">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    Important Concepts & Definitions
                  </div>
                  <ul className="list-disc pl-5 space-y-1 text-xs">
                    {activeMaterial.keyConcepts.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <button
                type="button"
                onClick={() => handleDownloadPdf(activeMaterial)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Authorized PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveMaterial(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                Close Reader
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
