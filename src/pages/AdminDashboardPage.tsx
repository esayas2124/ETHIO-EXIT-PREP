import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  FileText,
  Mail,
  Plus,
  Search,
  Send,
  Shield,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  DepartmentChangeRequest,
  ExamAttempt,
  ExamQuestion,
  MaterialSourceType,
  MockExam,
  PaymentConfig,
  PaymentRecord,
  QuestionDifficulty,
  QuestionSourceType,
  StudentProfile,
  StudyMaterial,
  SupportRequest,
} from '../types';
import {
  adminBulkCreateQuestions,
  adminCreateAnnouncement,
  adminCreateMaterial,
  adminCreateMockExam,
  adminCreateQuestion,
  adminDeleteMaterial,
  adminDeleteQuestion,
  adminLoadAllAttempts,
  adminLoadAllDeptChangeRequests,
  adminLoadAllMaterials,
  adminLoadAllMockExams,
  adminLoadAllPayments,
  adminLoadAllQuestions,
  adminLoadAllStudents,
  adminLoadAllSupportRequests,
  adminRespondSupportRequest,
  adminSeedPlatformCatalog,
  loadPaymentConfig,
  updatePaymentConfig,
} from '../services/firestoreService';
import {
  approvePaymentOnServer,
  fetchAuthorizedBlobUrl,
  getEmailStatus,
  rejectPaymentOnServer,
  reviewDeptChangeOnServer,
  sendAdminTestEmail,
  sendNotificationEmail,
  setStudentSuspensionOnServer,
  syncAdminClaimsOnServer,
  uploadMaterialPdf,
} from '../services/apiClient';
import { DEFAULT_PAYMENT_CONFIG } from '../data/ethiopiaCatalog';

type AdminTab = 'overview' | 'payments' | 'students' | 'materials' | 'questions' | 'settings';

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escapeCsv = (val: string | number) => {
    const s = String(val ?? '');
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join(
    '\n',
  );
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const AdminDashboardPage: React.FC = () => {
  const { user, isAdmin, departments, navigate, toast, refreshUserData } = useApp();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [students, setStudents] = useState<StudentProfile[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [deptRequests, setDeptRequests] = useState<DepartmentChangeRequest[]>([]);
  const [materials, setMaterials] = useState<StudyMaterial[]>([]);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [mockExams, setMockExams] = useState<MockExam[]>([]);
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [supportRequests, setSupportRequests] = useState<SupportRequest[]>([]);
  const [emailStatus, setEmailStatus] = useState<{
    configured: boolean;
    provider: string;
    adminEmail: string;
    emailFrom?: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  // Filters & Modals
  const [studentSearch, setStudentSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(null);
  const [rejectReasonMap, setRejectReasonMap] = useState<Record<string, string>>({});

  // Payment Config Form
  const [payCfgForm, setPayCfgForm] = useState<Omit<PaymentConfig, 'updatedAt'>>(DEFAULT_PAYMENT_CONFIG);

  // New Material Form
  const [matDeptId, setMatDeptId] = useState(departments[0]?.id || 'economics');
  const [matTitle, setMatTitle] = useState('');
  const [matSubject, setMatSubject] = useState('');
  const [matCategory, setMatCategory] = useState('Course Review');
  const [matSource, setMatSource] = useState<MaterialSourceType>('Original Practice Material');
  const [matDesc, setMatDesc] = useState('');
  const [matBody, setMatBody] = useState('');
  const [matConcepts, setMatConcepts] = useState('');
  const [matPdfFile, setMatPdfFile] = useState<File | null>(null);

  // New Question Form
  const [qDeptId, setQDeptId] = useState(departments[0]?.id || 'economics');
  const [qSubject, setQSubject] = useState('');
  const [qDifficulty, setQDifficulty] = useState<QuestionDifficulty>('Exit Exam Standard');
  const [qSource, setQSource] = useState<QuestionSourceType>('Original Practice Material');
  const [qText, setQText] = useState('');
  const [qOpt0, setQOpt0] = useState('');
  const [qOpt1, setQOpt1] = useState('');
  const [qOpt2, setQOpt2] = useState('');
  const [qOpt3, setQOpt3] = useState('');
  const [qCorrectIdx, setQCorrectIdx] = useState(0);
  const [qExplanation, setQExplanation] = useState('');
  const [bulkJson, setBulkJson] = useState('');

  // New Mock Exam Form
  const [mockDeptId, setMockDeptId] = useState(departments[0]?.id || 'economics');
  const [mockTitle, setMockTitle] = useState('');
  const [mockSubject, setMockSubject] = useState('All Core Courses');
  const [mockDuration, setMockDuration] = useState(45);
  const [mockCount, setMockCount] = useState(20);
  const [mockThreshold, setMockThreshold] = useState(50);

  // Announcement & Support Reply
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');
  const [annDeptId, setAnnDeptId] = useState('ALL');
  const [supportReplies, setSupportReplies] = useState<Record<string, string>>({});

  const loadAllAdminData = async () => {
    setLoading(true);
    try {
      const [st, pay, dcr, mats, qs, mocks, atts, sups, cfg, em] = await Promise.all([
        adminLoadAllStudents(),
        adminLoadAllPayments(),
        adminLoadAllDeptChangeRequests(),
        adminLoadAllMaterials(),
        adminLoadAllQuestions(),
        adminLoadAllMockExams(),
        adminLoadAllAttempts(),
        adminLoadAllSupportRequests(),
        loadPaymentConfig(),
        getEmailStatus().catch(() => null),
      ]);
      setStudents(st);
      setPayments(pay);
      setDeptRequests(dcr);
      setMaterials(mats);
      setQuestions(qs);
      setMockExams(mocks);
      setAttempts(atts);
      setSupportRequests(sups);
      setPayCfgForm({
        accountHolder: cfg.accountHolder,
        bankName: cfg.bankName,
        bankAccountNumber: cfg.bankAccountNumber,
        telebirrNumber: cfg.telebirrNumber,
        cbeBirrNumber: cfg.cbeBirrNumber || cfg.telebirrNumber,
        subscriptionFeeEtb: 300,
        adminEmail: cfg.adminEmail,
        instructions: cfg.instructions || '',
      });
      if (em) setEmailStatus(em);
    } catch (err) {
      toast('Admin data error', err instanceof Error ? err.message : 'Unable to load console', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAdmin) {
      loadAllAdminData();
    }
  }, [isAdmin]);

  useEffect(() => {
    return () => {
      if (receiptPreviewUrl) URL.revokeObjectURL(receiptPreviewUrl);
    };
  }, [receiptPreviewUrl]);

  if (!user || !isAdmin) {
    return (
      <div className="max-w-xl mx-auto px-4 py-14">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
          <Shield className="w-8 h-8 text-rose-600 mx-auto" />
          <h1 className="text-2xl font-display font-bold">Administrator Access Required</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            This console is restricted exclusively to verified administrators
            (serekebirhan19@gmail.com and esayashailu1221@gmail.com).
          </p>
          <button
            type="button"
            onClick={() => navigate('admin-login')}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer"
          >
            Administrator Login
          </button>
        </div>
      </div>
    );
  }

  const pendingPayments = payments.filter((p) => p.status === 'pending');
  const approvedPayments = payments.filter((p) => p.status === 'approved');
  const activeSubscribers = students.filter((s) => s.subscriptionStatus === 'active');

  const deptSubscriberCounts = departments
    .map((d) => ({
      name: d.name,
      count: activeSubscribers.filter((s) => s.subscribedDepartmentId === d.id).length,
    }))
    .filter((d) => d.count > 0);

  const handleSeedCatalog = async () => {
    try {
      const res = await adminSeedPlatformCatalog();
      await refreshUserData();
      await loadAllAdminData();
      toast('Catalog synchronized', `${res.seededCount} starter records initialized.`, 'success');
    } catch (err) {
      toast('Seed error', err instanceof Error ? err.message : 'Failed', 'error');
    }
  };

  const handleApprove = async (payment: PaymentRecord) => {
    try {
      await approvePaymentOnServer(payment.id, 'Verified and approved.');
      try {
        await sendNotificationEmail('payment_approved', {
          paymentId: payment.id,
          studentName: payment.studentName,
          studentEmail: payment.studentEmail,
          studentCode: payment.studentCode,
          departmentName: payment.departmentName,
          paymentMethod: payment.paymentMethod,
          transactionReference: payment.transactionReference,
          amountEtb: payment.amountEtb,
          status: 'ACTIVE',
        });
      } catch {
        // Notification email failure should not hide a successful approval
      }
      await loadAllAdminData();
      toast('Payment approved', `${payment.studentName} is now ACTIVE for ${payment.departmentName}.`, 'success');
    } catch (err) {
      toast('Approval error', err instanceof Error ? err.message : 'Unable to approve', 'error');
    }
  };

  const handleReject = async (payment: PaymentRecord) => {
    const reason = (rejectReasonMap[payment.id] || '').trim() || 'Transaction reference could not be verified.';
    try {
      await rejectPaymentOnServer(payment.id, reason);
      try {
        await sendNotificationEmail('payment_rejected', {
          paymentId: payment.id,
          studentName: payment.studentName,
          studentEmail: payment.studentEmail,
          departmentName: payment.departmentName,
          paymentMethod: payment.paymentMethod,
          transactionReference: payment.transactionReference,
          amountEtb: payment.amountEtb,
          status: 'REJECTED',
          reason,
        });
      } catch {
        // Notification email failure should not hide a successful rejection
      }
      await loadAllAdminData();
      toast('Payment rejected', `Notification queued for ${payment.studentEmail}.`, 'info');
    } catch (err) {
      toast('Rejection error', err instanceof Error ? err.message : 'Unable to reject', 'error');
    }
  };

  const handleViewReceipt = async (url: string) => {
    try {
      const blobUrl = await fetchAuthorizedBlobUrl(url);
      setReceiptPreviewUrl(blobUrl);
    } catch (err) {
      toast('Error', err instanceof Error ? err.message : 'Cannot load receipt', 'error');
    }
  };

  const handleToggleSuspension = async (st: StudentProfile) => {
    const action = st.subscriptionStatus === 'suspended' ? 'unsuspend' : 'suspend';
    try {
      const res = await setStudentSuspensionOnServer(st.uid, action);
      try {
        await sendNotificationEmail('account_status_changed', {
          studentName: st.fullName,
          studentEmail: st.email,
          departmentName: st.departmentName,
          status: res.subscriptionStatus.toUpperCase(),
        });
      } catch {
        // Non-blocking email dispatch
      }
      await loadAllAdminData();
      toast(
        action === 'suspend' ? 'Account suspended' : 'Suspension lifted',
        `${st.fullName} status changed to ${res.subscriptionStatus}.`,
        'success',
      );
    } catch (err) {
      toast('Error', err instanceof Error ? err.message : 'Status update failed', 'error');
    }
  };

  const handleCreateMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    const dept = departments.find((d) => d.id === matDeptId);
    if (!dept) return;
    try {
      let fileUrl: string | undefined;
      if (matPdfFile) {
        const up = await uploadMaterialPdf(matPdfFile, dept.id);
        fileUrl = up.fileUrl;
      }
      await adminCreateMaterial({
        departmentId: dept.id,
        departmentName: dept.name,
        subject: matSubject.trim(),
        category: matCategory,
        sourceType: matSource,
        title: matTitle.trim(),
        description: matDesc.trim(),
        contentBody: matBody.trim(),
        keyConcepts: matConcepts
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        fileUrl,
        year: 2026,
      });
      setMatTitle('');
      setMatSubject('');
      setMatDesc('');
      setMatBody('');
      setMatConcepts('');
      setMatPdfFile(null);
      await loadAllAdminData();
      toast('Study material published', `Added to ${dept.name}.`, 'success');
    } catch (err) {
      toast('Error', err instanceof Error ? err.message : 'Failed to create material', 'error');
    }
  };

  const handleCreateQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const dept = departments.find((d) => d.id === qDeptId);
    if (!dept) return;
    try {
      await adminCreateQuestion({
        departmentId: dept.id,
        departmentName: dept.name,
        subject: qSubject.trim(),
        difficulty: qDifficulty,
        sourceType: qSource,
        questionText: qText.trim(),
        options: [qOpt0.trim(), qOpt1.trim(), qOpt2.trim(), qOpt3.trim()],
        correctIndex: qCorrectIdx,
        explanation: qExplanation.trim(),
        distractorRationales: [],
        relatedConcepts: [qSubject.trim()],
        isDemoSample: false,
      });
      setQText('');
      setQOpt0('');
      setQOpt1('');
      setQOpt2('');
      setQOpt3('');
      setQExplanation('');
      await loadAllAdminData();
      toast('Question added', `Saved to ${dept.name} question bank.`, 'success');
    } catch (err) {
      toast('Error', err instanceof Error ? err.message : 'Failed to add question', 'error');
    }
  };

  const handleBulkImport = async () => {
    try {
      const parsed = JSON.parse(bulkJson);
      if (!Array.isArray(parsed)) throw new Error('Bulk JSON must be an array of question objects.');
      const dept = departments.find((d) => d.id === qDeptId) || departments[0];
      const formatted = parsed.map((item: any) => ({
        departmentId: item.departmentId || dept.id,
        departmentName: item.departmentName || dept.name,
        subject: item.subject || 'Core Course',
        difficulty: item.difficulty || 'Exit Exam Standard',
        sourceType: item.sourceType || 'Original Practice Material',
        questionText: String(item.questionText || ''),
        options: Array.isArray(item.options) ? item.options.slice(0, 5) : [],
        correctIndex: Number(item.correctIndex || 0),
        explanation: String(item.explanation || 'See department study notes.'),
        distractorRationales: Array.isArray(item.distractorRationales)
          ? item.distractorRationales
          : [],
        relatedConcepts: Array.isArray(item.relatedConcepts) ? item.relatedConcepts : [],
        isDemoSample: false,
      }));
      const count = await adminBulkCreateQuestions(formatted);
      setBulkJson('');
      await loadAllAdminData();
      toast('Bulk import complete', `${count} questions imported.`, 'success');
    } catch (err) {
      toast('Import failed', err instanceof Error ? err.message : 'Invalid JSON', 'error');
    }
  };

  const handleCreateMock = async (e: React.FormEvent) => {
    e.preventDefault();
    const dept = departments.find((d) => d.id === mockDeptId);
    if (!dept) return;
    try {
      await adminCreateMockExam({
        departmentId: dept.id,
        departmentName: dept.name,
        title: mockTitle.trim(),
        subject: mockSubject.trim(),
        difficulty: 'Mixed',
        questionCount: Number(mockCount),
        durationMinutes: Number(mockDuration),
        passThresholdPercent: Number(mockThreshold),
        isWeeklyMock: true,
      });
      setMockTitle('');
      await loadAllAdminData();
      toast('Mock exam created', `Available to active ${dept.name} subscribers.`, 'success');
    } catch (err) {
      toast('Error', err instanceof Error ? err.message : 'Failed', 'error');
    }
  };

  const handleSavePaymentConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updatePaymentConfig(payCfgForm);
      await refreshUserData();
      toast('Payment configuration saved', 'Students now see the updated details.', 'success');
    } catch (err) {
      toast('Error', err instanceof Error ? err.message : 'Save failed', 'error');
    }
  };

  const filteredStudents = students.filter(
    (s) =>
      s.fullName.toLowerCase().includes(studentSearch.toLowerCase()) ||
      s.email.toLowerCase().includes(studentSearch.toLowerCase()) ||
      s.university.toLowerCase().includes(studentSearch.toLowerCase()) ||
      s.departmentName.toLowerCase().includes(studentSearch.toLowerCase()),
  );

  const filteredPayments = payments.filter((p) =>
    paymentFilter === 'all' ? true : p.status === paymentFilter,
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-emerald-800 dark:text-emerald-400">
            Administrator Console · {user.email}
          </div>
          <h1 className="text-3xl font-display font-bold text-slate-900 dark:text-white">
            ETHIO EXIT PREP Management
          </h1>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={async () => {
              try {
                const res = await syncAdminClaimsOnServer();
                toast(
                  'Admin claims synchronized',
                  res.synced.length > 0
                    ? `Verified claims updated for: ${res.synced.join(', ')}`
                    : 'No verified admin accounts found yet.',
                  'success',
                );
              } catch (err) {
                toast(
                  'Claims sync skipped',
                  err instanceof Error ? err.message : 'Deploy Cloud Functions or configure Admin IAM.',
                  'info',
                );
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5" />
            <span>Sync Admin Claims</span>
          </button>
          <button
            type="button"
            onClick={handleSeedCatalog}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5" />
            <span>Sync Starter Curriculum ({departments.length} Depts)</span>
          </button>
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                'ethio-exit-prep-students.csv',
                ['StudentCode', 'Name', 'Email', 'Phone', 'University', 'Department', 'Status'],
                students.map((s) => [
                  s.studentCode,
                  s.fullName,
                  s.email,
                  s.phone,
                  s.university,
                  s.departmentName,
                  s.subscriptionStatus,
                ]),
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-800 text-white rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Students CSV</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-fit">
        {(
          [
            ['overview', 'Overview & Stats'],
            ['payments', `Payments (${pendingPayments.length} Pending)`],
            ['students', `Students (${students.length})`],
            ['materials', `Study Library (${materials.length})`],
            ['questions', `Questions & Mocks (${questions.length})`],
            ['settings', 'Payment Config & Support'],
          ] as Array<[AdminTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              tab === id
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="h-48 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse" />
      ) : (
        <>
          {/* TAB 1: OVERVIEW */}
          {tab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                  <div className="text-xs text-slate-500">Registered Students</div>
                  <div className="text-2xl font-display font-bold font-mono-tabular mt-1">
                    {students.length}
                  </div>
                </div>
                <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                  <div className="text-xs text-slate-500">Pending Payment Reviews</div>
                  <div className="text-2xl font-display font-bold font-mono-tabular text-amber-600 mt-1">
                    {pendingPayments.length}
                  </div>
                </div>
                <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                  <div className="text-xs text-slate-500">Active Subscribers</div>
                  <div className="text-2xl font-display font-bold font-mono-tabular text-emerald-700 dark:text-emerald-400 mt-1">
                    {activeSubscribers.length}
                  </div>
                </div>
                <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                  <div className="text-xs text-slate-500">Approved Revenue</div>
                  <div className="text-2xl font-display font-bold font-mono-tabular mt-1">
                    {approvedPayments.length * 300} ETB
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                  <h2 className="text-base font-semibold">Active Subscribers by Department</h2>
                  {deptSubscriberCounts.length === 0 ? (
                    <p className="text-sm text-slate-500">No active subscribers yet.</p>
                  ) : (
                    <div className="space-y-2 text-sm">
                      {deptSubscriberCounts.map((d) => (
                        <div key={d.name} className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                          <span>{d.name}</span>
                          <span className="font-mono-tabular font-semibold">{d.count}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="text-xs text-slate-500 pt-2 font-mono-tabular">
                    Total Exam Attempts Logged: {attempts.length} · Average Score:{' '}
                    {attempts.length > 0
                      ? (attempts.reduce((a, b) => a + b.scorePercent, 0) / attempts.length).toFixed(1)
                      : 0}
                    %
                  </div>
                </div>

                {/* Real Email Service Integration Card */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold flex items-center gap-2">
                      <Mail className="w-4 h-4 text-emerald-700" />
                      <span>Resend Email Integration</span>
                    </h2>
                    <span className="text-xs font-mono-tabular">
                      {emailStatus?.configured ? 'Active (Resend)' : 'Setup Needed'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    All registration, payment, activation, and support alerts dispatch via Resend to{' '}
                    <strong>{emailStatus?.adminEmail || 'ESAYASHAILU1221@GMAIL.COM'}</strong>
                    {emailStatus?.emailFrom ? ` from ${emailStatus.emailFrom}` : ''}.
                    {!emailStatus?.configured &&
                      ' Set RESEND_API_KEY and EMAIL_FROM in Settings > Secrets to enable live email delivery.'}
                  </p>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await sendAdminTestEmail();
                      toast(
                        res.sent ? 'Test email sent!' : 'Email not configured',
                        res.sent ? `Check ${emailStatus?.adminEmail}` : res.error,
                        res.sent ? 'success' : 'error',
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send Test Notification to ESAYASHAILU1221@GMAIL.COM</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: PAYMENTS */}
          {tab === 'payments' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  {(['pending', 'approved', 'rejected', 'all'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setPaymentFilter(f)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer ${
                        paymentFilter === f ? 'bg-white dark:bg-slate-900 shadow-sm' : ''
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    downloadCsv(
                      'ethio-exit-prep-payments.csv',
                      ['PaymentID', 'Student', 'Email', 'Department', 'Method', 'Reference', 'AmountETB', 'Status'],
                      payments.map((p) => [
                        p.id,
                        p.studentName,
                        p.studentEmail,
                        p.departmentName,
                        p.paymentMethod,
                        p.transactionReference,
                        p.amountEtb,
                        p.status,
                      ]),
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Payments CSV</span>
                </button>
              </div>

              {filteredPayments.length === 0 ? (
                <p className="text-sm text-slate-500">No payments matching this filter.</p>
              ) : (
                <div className="space-y-3">
                  {filteredPayments.map((p) => (
                    <div
                      key={p.id}
                      className="p-4 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    >
                      <div className="space-y-1 text-sm">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {p.studentName} · <span className="font-normal text-slate-500">{p.studentEmail}</span>
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-300">
                          Department: <strong>{p.departmentName}</strong> · Method: {p.paymentMethod} · Payer: {p.payerName}
                        </div>
                        <div className="text-xs font-mono-tabular text-slate-500">
                          Ref: <strong>{p.transactionReference}</strong> · {p.amountEtb} ETB · Status: {p.status.toUpperCase()}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {p.receiptUrl && (
                          <button
                            type="button"
                            onClick={() => handleViewReceipt(p.receiptUrl!)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>Review Receipt</span>
                          </button>
                        )}
                        {p.status === 'pending' && (
                          <>
                            <input
                              type="text"
                              placeholder="Rejection reason (optional)"
                              value={rejectReasonMap[p.id] || ''}
                              onChange={(e) =>
                                setRejectReasonMap((m) => ({ ...m, [p.id]: e.target.value }))
                              }
                              className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                            />
                            <button
                              type="button"
                              onClick={() => handleApprove(p)}
                              className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Approve & Activate</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReject(p)}
                              className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Reject</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: STUDENTS & DEPT REQUESTS */}
          {tab === 'students' && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Search students by name, email, university, or department..."
                    className="w-full pl-10 pr-4 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 pr-3">ID</th>
                        <th className="py-2 pr-3">Student</th>
                        <th className="py-2 pr-3">University</th>
                        <th className="py-2 pr-3">Department</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredStudents.map((st) => (
                        <tr key={st.uid}>
                          <td className="py-2.5 pr-3 font-mono-tabular text-xs">{st.studentCode}</td>
                          <td className="py-2.5 pr-3">
                            <div className="font-medium">{st.fullName}</div>
                            <div className="text-xs text-slate-500">{st.email}</div>
                          </td>
                          <td className="py-2.5 pr-3 text-xs">{st.university}</td>
                          <td className="py-2.5 pr-3 text-xs">{st.departmentName}</td>
                          <td className="py-2.5 pr-3 capitalize font-medium text-xs">
                            {st.subscriptionStatus}
                          </td>
                          <td className="py-2.5">
                            <div className="flex gap-1.5">
                              {st.subscriptionStatus === 'suspended' ? (
                                <button
                                  type="button"
                                  onClick={() => handleToggleSuspension(st)}
                                  className="px-2.5 py-1 text-xs border border-emerald-600 text-emerald-700 dark:text-emerald-300 rounded cursor-pointer"
                                >
                                  Lift Suspension
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleToggleSuspension(st)}
                                  className="px-2.5 py-1 text-xs border border-rose-400 text-rose-700 dark:text-rose-300 rounded cursor-pointer"
                                >
                                  Suspend
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Department Change Requests */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                <h2 className="text-base font-semibold">Department Change Requests</h2>
                {deptRequests.length === 0 ? (
                  <p className="text-sm text-slate-500">No department change requests pending.</p>
                ) : (
                  <div className="space-y-3">
                    {deptRequests.map((req) => (
                      <div
                        key={req.id}
                        className="p-4 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="text-sm space-y-1">
                          <div className="font-semibold">
                            {req.studentName} ({req.studentEmail})
                          </div>
                          <div className="text-xs text-slate-500">
                            {req.currentDepartmentName} → {req.requestedDepartmentName} · Status:{' '}
                            {req.status}
                          </div>
                          <div className="text-xs text-slate-600 dark:text-slate-300">
                            Reason: {req.reason}
                          </div>
                        </div>
                        {req.status === 'pending' && (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={async () => {
                                const note = 'Approved; complete 300 ETB payment for new department.';
                                try {
                                  await reviewDeptChangeOnServer(req.id, 'approved', note);
                                  await loadAllAdminData();
                                  toast('Department switch approved', undefined, 'success');
                                } catch (err) {
                                  toast(
                                    'Review error',
                                    err instanceof Error ? err.message : 'Unable to approve switch',
                                    'error',
                                  );
                                }
                              }}
                              className="px-3 py-1.5 text-xs font-semibold bg-emerald-800 text-white rounded cursor-pointer"
                            >
                              Approve Switch
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const note = 'Request declined.';
                                try {
                                  await reviewDeptChangeOnServer(req.id, 'rejected', note);
                                  await loadAllAdminData();
                                  toast('Request rejected', undefined, 'info');
                                } catch (err) {
                                  toast(
                                    'Review error',
                                    err instanceof Error ? err.message : 'Unable to reject switch',
                                    'error',
                                  );
                                }
                              }}
                              className="px-3 py-1.5 text-xs font-semibold bg-rose-700 text-white rounded cursor-pointer"
                            >
                              Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: STUDY MATERIALS */}
          {tab === 'materials' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleCreateMaterial}
                className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3"
              >
                <h2 className="text-base font-semibold">Publish Study Material</h2>
                <select
                  value={matDeptId}
                  onChange={(e) => setMatDeptId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
                <input
                  required
                  placeholder="Material Title"
                  value={matTitle}
                  onChange={(e) => setMatTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <input
                  required
                  placeholder="Course / Subject (e.g., Econometrics)"
                  value={matSubject}
                  onChange={(e) => setMatSubject(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={matCategory}
                    onChange={(e) => setMatCategory(e.target.value)}
                    className="px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option>Previous Exit Exam</option>
                    <option>Model Exam</option>
                    <option>Course Review</option>
                    <option>Chapter Notes</option>
                    <option>PDF Study Material</option>
                    <option>Concepts & Definitions</option>
                  </select>
                  <select
                    value={matSource}
                    onChange={(e) => setMatSource(e.target.value as MaterialSourceType)}
                    className="px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="Original Practice Material">Original Practice Material</option>
                    <option value="University Material">University Material</option>
                    <option value="Official Previous Exam">Official Previous Exam</option>
                    <option value="AI-Generated Model Material">AI-Generated Model Material</option>
                  </select>
                </div>
                <textarea
                  required
                  rows={2}
                  placeholder="Short description..."
                  value={matDesc}
                  onChange={(e) => setMatDesc(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <textarea
                  required
                  rows={4}
                  placeholder="Full study notes & explanation body..."
                  value={matBody}
                  onChange={(e) => setMatBody(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <input
                  placeholder="Key concepts (comma-separated)"
                  value={matConcepts}
                  onChange={(e) => setMatConcepts(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <label className="flex items-center gap-2 p-2.5 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg text-xs cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>{matPdfFile ? matPdfFile.name : 'Optional: Upload PDF Attachment'}</span>
                  <input
                    type="file"
                    accept="application/pdf"
                    className="hidden"
                    onChange={(e) => setMatPdfFile(e.target.files?.[0] || null)}
                  />
                </label>
                <button
                  type="submit"
                  className="w-full py-2.5 text-sm font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer"
                >
                  Publish Material
                </button>
              </form>

              <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
                <h2 className="text-base font-semibold">Library Content ({materials.length})</h2>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[600px] overflow-y-auto">
                  {materials.map((m) => (
                    <div key={m.id} className="py-3 flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold">{m.title}</div>
                        <div className="text-xs text-slate-500">
                          {m.departmentName} · {m.subject} · {m.category}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminDeleteMaterial(m.id);
                          await loadAllAdminData();
                          toast('Material deleted', undefined, 'info');
                        }}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: QUESTIONS & MOCK EXAMS */}
          {tab === 'questions' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleCreateQuestion}
                  className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3"
                >
                  <h2 className="text-base font-semibold">Add Examination Question</h2>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={qDeptId}
                      onChange={(e) => setQDeptId(e.target.value)}
                      className="px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                    <input
                      required
                      placeholder="Course / Subject"
                      value={qSubject}
                      onChange={(e) => setQSubject(e.target.value)}
                      className="px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={qDifficulty}
                      onChange={(e) => setQDifficulty(e.target.value as QuestionDifficulty)}
                      className="px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      <option>Foundation</option>
                      <option>Intermediate</option>
                      <option>Exit Exam Standard</option>
                      <option>Challenging</option>
                    </select>
                    <select
                      value={qSource}
                      onChange={(e) => setQSource(e.target.value as QuestionSourceType)}
                      className="px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      <option value="Original Practice Material">Original Practice Material</option>
                      <option value="University Material">University Material</option>
                      <option value="Official Previous Exam">Official Previous Exam</option>
                      <option value="AI-Generated Model Question">AI-Generated Model Question</option>
                    </select>
                  </div>
                  <textarea
                    required
                    rows={2}
                    placeholder="Question text..."
                    value={qText}
                    onChange={(e) => setQText(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input required placeholder="Option A" value={qOpt0} onChange={(e) => setQOpt0(e.target.value)} className="px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                    <input required placeholder="Option B" value={qOpt1} onChange={(e) => setQOpt1(e.target.value)} className="px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                    <input required placeholder="Option C" value={qOpt2} onChange={(e) => setQOpt2(e.target.value)} className="px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                    <input required placeholder="Option D" value={qOpt3} onChange={(e) => setQOpt3(e.target.value)} className="px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  </div>
                  <select
                    value={qCorrectIdx}
                    onChange={(e) => setQCorrectIdx(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value={0}>Correct Answer: Option A</option>
                    <option value={1}>Correct Answer: Option B</option>
                    <option value={2}>Correct Answer: Option C</option>
                    <option value={3}>Correct Answer: Option D</option>
                  </select>
                  <textarea
                    required
                    rows={2}
                    placeholder="Detailed answer explanation..."
                    value={qExplanation}
                    onChange={(e) => setQExplanation(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="w-full py-2 text-sm font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer"
                  >
                    Save Question
                  </button>
                </form>

                {/* Create Mock Exam + Bulk Import */}
                <div className="lg:col-span-6 space-y-6">
                  <form
                    onSubmit={handleCreateMock}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3"
                  >
                    <h2 className="text-base font-semibold">Create Timed Mock Examination</h2>
                    <select
                      value={mockDeptId}
                      onChange={(e) => setMockDeptId(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                    <input
                      required
                      placeholder="Mock Exam Title"
                      value={mockTitle}
                      onChange={(e) => setMockTitle(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <input type="number" min={1} max={200} value={mockCount} onChange={(e) => setMockCount(Number(e.target.value))} placeholder="Questions" className="px-3 py-2 text-xs font-mono-tabular bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                      <input type="number" min={5} max={240} value={mockDuration} onChange={(e) => setMockDuration(Number(e.target.value))} placeholder="Minutes" className="px-3 py-2 text-xs font-mono-tabular bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                      <input type="number" min={40} max={90} value={mockThreshold} onChange={(e) => setMockThreshold(Number(e.target.value))} placeholder="Pass %" className="px-3 py-2 text-xs font-mono-tabular bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg" />
                    </div>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 rounded-lg cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Publish Mock Exam ({mockExams.length} total)</span>
                    </button>
                  </form>

                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
                    <h2 className="text-base font-semibold">Bulk Import Questions (JSON Array)</h2>
                    <textarea
                      rows={4}
                      value={bulkJson}
                      onChange={(e) => setBulkJson(e.target.value)}
                      placeholder='[{"subject":"Macroeconomics","questionText":"...","options":["A","B","C","D"],"correctIndex":0,"explanation":"..."}]'
                      className="w-full px-3 py-2 text-xs font-mono-tabular bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={handleBulkImport}
                      className="px-4 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                    >
                      Import Questions to Selected Department
                    </button>
                  </div>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
                <h2 className="text-base font-semibold">Question Bank ({questions.length})</h2>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
                  {questions.map((q) => (
                    <div key={q.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="text-sm">
                        <div className="font-medium">{q.questionText}</div>
                        <div className="text-xs text-slate-500">
                          {q.departmentName} · {q.subject} · {q.difficulty} · {q.sourceType}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminDeleteQuestion(q.id);
                          await loadAllAdminData();
                        }}
                        className="p-1.5 text-rose-600 rounded cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 6: PAYMENT CONFIG, ANNOUNCEMENTS & SUPPORT */}
          {tab === 'settings' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleSavePaymentConfig}
                className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
              >
                <h2 className="text-base font-semibold">Official Payment Account Settings</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Account Holder</label>
                    <input
                      required
                      value={payCfgForm.accountHolder}
                      onChange={(e) => setPayCfgForm((f) => ({ ...f, accountHolder: e.target.value }))}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Bank Name</label>
                    <input
                      required
                      value={payCfgForm.bankName}
                      onChange={(e) => setPayCfgForm((f) => ({ ...f, bankName: e.target.value }))}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">CBE Account Number</label>
                    <input
                      required
                      value={payCfgForm.bankAccountNumber}
                      onChange={(e) =>
                        setPayCfgForm((f) => ({ ...f, bankAccountNumber: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-sm font-mono-tabular bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Telebirr / CBE Birr Number</label>
                    <input
                      required
                      value={payCfgForm.telebirrNumber}
                      onChange={(e) =>
                        setPayCfgForm((f) => ({
                          ...f,
                          telebirrNumber: e.target.value,
                          cbeBirrNumber: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 text-sm font-mono-tabular bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Student Payment Instructions</label>
                  <textarea
                    rows={3}
                    value={payCfgForm.instructions || ''}
                    onChange={(e) => setPayCfgForm((f) => ({ ...f, instructions: e.target.value }))}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  className="px-5 py-2 text-sm font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer"
                >
                  Save Payment Details
                </button>
              </form>

              <div className="lg:col-span-6 space-y-6">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const dept = departments.find((d) => d.id === annDeptId);
                    try {
                      await adminCreateAnnouncement({
                        title: annTitle,
                        message: annMessage,
                        departmentId: annDeptId,
                        departmentName: annDeptId === 'ALL' ? 'All Departments' : dept?.name,
                        createdBy: user.email || 'Administrator',
                      });
                      setAnnTitle('');
                      setAnnMessage('');
                      await refreshUserData();
                      toast('Announcement published', undefined, 'success');
                    } catch (err) {
                      toast(
                        'Announcement error',
                        err instanceof Error ? err.message : 'Unable to publish announcement',
                        'error',
                      );
                    }
                  }}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3"
                >
                  <h2 className="text-base font-semibold">Broadcast Announcement</h2>
                  <select
                    value={annDeptId}
                    onChange={(e) => setAnnDeptId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="ALL">All Departments</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    placeholder="Announcement Title"
                    value={annTitle}
                    onChange={(e) => setAnnTitle(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <textarea
                    required
                    rows={3}
                    placeholder="Message to students..."
                    value={annMessage}
                    onChange={(e) => setAnnMessage(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer"
                  >
                    Publish Announcement
                  </button>
                </form>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
                  <h2 className="text-base font-semibold">
                    Student Support Requests ({supportRequests.length})
                  </h2>
                  {supportRequests.length === 0 ? (
                    <p className="text-xs text-slate-500">No support requests logged.</p>
                  ) : (
                    <div className="space-y-3 max-h-80 overflow-y-auto">
                      {supportRequests.map((sr) => (
                        <div
                          key={sr.id}
                          className="p-3.5 border border-slate-200 dark:border-slate-800 rounded-lg space-y-2 text-xs"
                        >
                          <div className="font-semibold">
                            {sr.subject} — {sr.name} ({sr.email})
                          </div>
                          <p className="text-slate-600 dark:text-slate-300">{sr.message}</p>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              placeholder="Write reply..."
                              value={supportReplies[sr.id] || sr.adminReply || ''}
                              onChange={(e) =>
                                setSupportReplies((m) => ({ ...m, [sr.id]: e.target.value }))
                              }
                              className="flex-1 px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                const reply = supportReplies[sr.id] || 'Resolved by administrator.';
                                await adminRespondSupportRequest(sr.id, 'resolved', reply);
                                try {
                                  await sendNotificationEmail('support_reply', {
                                    supportRequestId: sr.id,
                                    studentName: sr.name,
                                    studentEmail: sr.email,
                                    subject: sr.subject,
                                    message: reply,
                                  });
                                } catch {
                                  // Support update already saved
                                }
                                await loadAllAdminData();
                                toast('Support reply saved', undefined, 'success');
                              }}
                              className="px-3 py-1.5 bg-emerald-800 text-white rounded cursor-pointer"
                            >
                              Resolve & Reply
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {receiptPreviewUrl && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl max-w-2xl w-full p-4 space-y-3 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">Student Payment Receipt</span>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(receiptPreviewUrl);
                  setReceiptPreviewUrl(null);
                }}
                className="text-xs px-3 py-1.5 bg-slate-100 dark:bg-slate-800 rounded cursor-pointer"
              >
                Close
              </button>
            </div>
            <iframe src={receiptPreviewUrl} title="Receipt" className="w-full h-[65vh] rounded" />
          </div>
        </div>
      )}
    </div>
  );
};
