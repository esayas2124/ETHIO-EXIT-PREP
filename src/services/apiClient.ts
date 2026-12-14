import { httpsCallable } from 'firebase/functions';
import { getBlob, ref, uploadBytes } from 'firebase/storage';
import { auth, functions, storage } from '../firebase';
import type { ExamAttempt, PracticeCheckResult, ServerReviewKey } from '../types';

function sanitizeFileSegment(name: string): string {
  return (
    name
      .replace(/\.\.+/g, '_')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .slice(0, 80) || 'file'
  );
}

async function getIdTokenOrThrow(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to continue.');
  }
  return user.getIdToken();
}

export async function sendNotificationEmail(
  eventType: string,
  context: Record<string, unknown>,
): Promise<{
  sent: boolean;
  configured: boolean;
  provider: string;
  adminNotified?: boolean;
  studentNotified?: boolean;
  error?: string;
}> {
  try {
    const token = await getIdTokenOrThrow();
    const res = await fetch('/api/email/notify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ eventType, context }),
    });
    return await res.json();
  } catch (err) {
    return {
      sent: false,
      configured: false,
      provider: 'none',
      error: err instanceof Error ? err.message : 'Notification failed',
    };
  }
}

export async function getEmailStatus(): Promise<{
  configured: boolean;
  provider: 'resend' | 'none';
  adminEmail: string;
  emailFrom?: string;
}> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/email/status', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('Unable to fetch email status.');
  return res.json();
}

export async function sendAdminTestEmail(): Promise<{
  sent: boolean;
  configured: boolean;
  provider: string;
  error?: string;
}> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/email/test', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  return res.json();
}

export async function verifyServerAdminStatus(): Promise<{
  isAdmin: boolean;
  emailVerified: boolean;
  email: string | null;
}> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/auth/admin-status', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    return { isAdmin: false, emailVerified: false, email: null };
  }
  return res.json();
}

export async function submitPublicContact(payload: {
  name: string;
  email: string;
  departmentName?: string;
  subject: string;
  message: string;
}) {
  const res = await fetch('/api/contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to send message.');
  return data;
}

export async function uploadPaymentReceipt(file: File): Promise<{
  fileName: string;
  receiptUrl: string;
}> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to upload your receipt.');

  const allowedTypes = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
  if (!allowedTypes.includes(file.type)) {
    throw new Error('Only PNG, JPG, WEBP, or PDF payment receipts are accepted.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Receipt file size must be 5 MB or less.');
  }

  const storagePath = `receipts/${user.uid}/${Date.now()}_${sanitizeFileSegment(file.name)}`;
  const storageRef = ref(storage, storagePath);
  await uploadBytes(storageRef, file, { contentType: file.type });

  return {
    fileName: file.name.slice(0, 160),
    receiptUrl: `storage:${storagePath}`,
  };
}

export async function uploadMaterialPdf(
  file: File,
  departmentId = 'general',
): Promise<{
  fileName: string;
  fileUrl: string;
}> {
  const user = auth.currentUser;
  if (!user) throw new Error('Administrator sign-in required.');

  if (file.type !== 'application/pdf') {
    throw new Error('Only PDF files are allowed for study material uploads.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('PDF file size must be 15 MB or less.');
  }

  const safeDept = departmentId.replace(/[^a-zA-Z0-9_-]+/g, '') || 'general';
  const storagePath = `materials/${safeDept}/${Date.now()}_${sanitizeFileSegment(file.name)}`;
  const storageRef = ref(storage, storagePath);
  await uploadBytes(storageRef, file, { contentType: 'application/pdf' });

  return {
    fileName: file.name.slice(0, 160),
    fileUrl: `storage:${storagePath}`,
  };
}

export async function fetchAuthorizedBlobUrl(apiOrStoragePath: string): Promise<string> {
  if (apiOrStoragePath.startsWith('storage:')) {
    const storagePath = apiOrStoragePath.slice('storage:'.length);
    if (!storagePath || storagePath.includes('..') || !/^(receipts|materials)\//.test(storagePath)) {
      throw new Error('Invalid authorized storage reference.');
    }
    const blob = await getBlob(ref(storage, storagePath));
    return URL.createObjectURL(blob);
  }
  if (!apiOrStoragePath.startsWith('/api/files/') && !apiOrStoragePath.startsWith('/api/materials/')) {
    throw new Error('Unsupported or unauthorized file reference.');
  }
  const token = await getIdTokenOrThrow();
  const res = await fetch(apiOrStoragePath, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'File access denied.' }));
    throw new Error(err.error || 'Unable to load file.');
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function downloadStudyMaterialPdf(
  materialId: string,
  safeTitle: string,
  fileUrl?: string | null,
): Promise<void> {
  let blob: Blob;
  if (fileUrl && fileUrl.startsWith('storage:')) {
    const storagePath = fileUrl.slice('storage:'.length);
    if (!storagePath || storagePath.includes('..') || !/^materials\//.test(storagePath)) {
      throw new Error('Invalid study material storage reference.');
    }
    blob = await getBlob(ref(storage, storagePath));
  } else {
    const token = await getIdTokenOrThrow();
    const res = await fetch(`/api/materials/${encodeURIComponent(materialId)}/download-pdf`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'Download unauthorized.' }));
      throw new Error(err.error || 'Failed to download PDF.');
    }
    blob = await res.blob();
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeTitle.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 60) || 'study_material'}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function callAiStudyAssistant(payload: {
  mode: 'ask' | 'generate_questions' | 'summarize' | 'revision_plan';
  departmentId: string;
  departmentName?: string;
  subject?: string;
  prompt: string;
  materialContent?: string;
  examStats?: string;
}) {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/ai/study-assistant', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'AI Study Assistant request failed.');
  }
  return data;
}

export async function checkPracticeAnswerOnServer(
  questionId: string,
  selectedOption: number,
): Promise<PracticeCheckResult> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/exams/check-answer', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ questionId, selectedOption }),
  });

  if (res.ok) {
    return (await res.json()) as PracticeCheckResult;
  }

  if (res.status !== 503 && res.status !== 404) {
    const err = await res.json().catch(() => ({ error: 'Unable to check answer.' }));
    throw new Error(err.error || 'Unable to check answer.');
  }

  // Fallback to deployed Firebase Cloud Function when preview server lacks Firestore Admin IAM
  const fn = httpsCallable<
    { questionId: string; selectedOption: number },
    PracticeCheckResult
  >(functions, 'checkPracticeAnswer');
  const out = await fn({ questionId, selectedOption });
  return out.data;
}

export async function gradeExamOnServer(payload: {
  examTitle: string;
  subject: string;
  mode: 'Timed Mock' | 'Practice Mode' | 'Daily Question';
  mockExamId?: string;
  passThreshold?: number;
  timeSpentSeconds: number;
  questionIds: string[];
  selectedAnswers: number[];
}): Promise<{ attempt: ExamAttempt; reviewKeys: Record<string, ServerReviewKey> }> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/exams/grade', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  if (res.ok) {
    return (await res.json()) as {
      attempt: ExamAttempt;
      reviewKeys: Record<string, ServerReviewKey>;
    };
  }

  if (res.status !== 503 && res.status !== 404) {
    const err = await res.json().catch(() => ({ error: 'Exam grading failed.' }));
    throw new Error(err.error || 'Exam grading failed.');
  }

  // Fallback to deployed Firebase Cloud Function
  const fn = httpsCallable<
    typeof payload,
    { attempt: ExamAttempt; reviewKeys: Record<string, ServerReviewKey> }
  >(functions, 'gradeExamSubmission');
  const out = await fn(payload);
  return out.data;
}

export async function syncAdminClaimsOnServer(): Promise<{ synced: string[] }> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/admin/sync-claims', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.ok) {
    return (await res.json()) as { synced: string[] };
  }
  const fn = httpsCallable<Record<string, never>, { synced: string[] }>(
    functions,
    'syncAdminCustomClaims',
  );
  const out = await fn({});
  return out.data;
}

export async function provisionSelfAdminOnServer(): Promise<{
  provisioned: boolean;
  uid?: string;
  email?: string;
}> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/admin/provision-self', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.ok) {
    return (await res.json()) as { provisioned: boolean; uid?: string; email?: string };
  }
  if (res.status !== 503 && res.status !== 404) {
    const err = await res.json().catch(() => ({ error: 'Administrator provisioning denied.' }));
    throw new Error(err.error || 'Administrator provisioning denied.');
  }
  const fn = httpsCallable<
    Record<string, never>,
    { provisioned: boolean; uid?: string; email?: string }
  >(functions, 'provisionSelfAdmin');
  const out = await fn({});
  return out.data;
}

export async function approvePaymentOnServer(
  paymentId: string,
  adminNote?: string,
): Promise<{
  approved: boolean;
  paymentId: string;
  studentId: string;
  subscribedDepartmentId: string;
}> {
  const token = await getIdTokenOrThrow();
  const res = await fetch(`/api/admin/payments/${encodeURIComponent(paymentId)}/approve`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ adminNote }),
  });
  if (res.ok) {
    return (await res.json()) as {
      approved: boolean;
      paymentId: string;
      studentId: string;
      subscribedDepartmentId: string;
    };
  }
  if (res.status !== 503 && res.status !== 404) {
    const err = await res.json().catch(() => ({ error: 'Payment approval failed.' }));
    throw new Error(err.error || 'Payment approval failed.');
  }
  const fn = httpsCallable<
    { paymentId: string; adminNote?: string },
    {
      approved: boolean;
      paymentId: string;
      studentId: string;
      subscribedDepartmentId: string;
    }
  >(functions, 'approvePayment');
  const out = await fn({ paymentId, adminNote });
  return out.data;
}

export async function rejectPaymentOnServer(
  paymentId: string,
  reason: string,
): Promise<{ rejected: boolean; paymentId: string; studentId: string }> {
  const token = await getIdTokenOrThrow();
  const res = await fetch(`/api/admin/payments/${encodeURIComponent(paymentId)}/reject`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ reason }),
  });
  if (res.ok) {
    return (await res.json()) as { rejected: boolean; paymentId: string; studentId: string };
  }
  if (res.status !== 503 && res.status !== 404) {
    const err = await res.json().catch(() => ({ error: 'Payment rejection failed.' }));
    throw new Error(err.error || 'Payment rejection failed.');
  }
  const fn = httpsCallable<
    { paymentId: string; reason: string },
    { rejected: boolean; paymentId: string; studentId: string }
  >(functions, 'rejectPayment');
  const out = await fn({ paymentId, reason });
  return out.data;
}

export async function reviewDeptChangeOnServer(
  requestId: string,
  decision: 'approved' | 'rejected',
  adminNote: string,
): Promise<{ updated: boolean; requestId?: string; decision: 'approved' | 'rejected' }> {
  const token = await getIdTokenOrThrow();
  const res = await fetch(
    `/api/admin/department-change-requests/${encodeURIComponent(requestId)}/review`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ decision, adminNote }),
    },
  );
  if (res.ok) {
    return (await res.json()) as {
      updated: boolean;
      requestId?: string;
      decision: 'approved' | 'rejected';
    };
  }
  if (res.status !== 503 && res.status !== 404) {
    const err = await res.json().catch(() => ({ error: 'Department change review failed.' }));
    throw new Error(err.error || 'Department change review failed.');
  }
  const fn = httpsCallable<
    { requestId: string; decision: 'approved' | 'rejected'; adminNote: string },
    { updated: boolean; requestId?: string; decision: 'approved' | 'rejected' }
  >(functions, 'reviewDepartmentChangeRequest');
  const out = await fn({ requestId, decision, adminNote });
  return out.data;
}

export async function setStudentSuspensionOnServer(
  studentId: string,
  action: 'suspend' | 'unsuspend',
  reason?: string,
): Promise<{ updated: boolean; studentId: string; subscriptionStatus: string }> {
  const token = await getIdTokenOrThrow();
  const res = await fetch(`/api/admin/students/${encodeURIComponent(studentId)}/status`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action, reason }),
  });
  if (res.ok) {
    return (await res.json()) as {
      updated: boolean;
      studentId: string;
      subscriptionStatus: string;
    };
  }
  if (res.status !== 503 && res.status !== 404) {
    const err = await res.json().catch(() => ({ error: 'Student status update failed.' }));
    throw new Error(err.error || 'Student status update failed.');
  }
  const fn = httpsCallable<
    { studentId: string; action: 'suspend' | 'unsuspend'; reason?: string },
    { updated: boolean; studentId: string; subscriptionStatus: string }
  >(functions, 'setStudentAccountSuspension');
  const out = await fn({ studentId, action, reason });
  return out.data;
}

export async function syncLeaderboardOnServer(): Promise<{ recalculated: boolean; uid?: string }> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/leaderboard/sync', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.ok) {
    return (await res.json()) as { recalculated: boolean; uid?: string };
  }
  if (res.status !== 503 && res.status !== 404) {
    const err = await res.json().catch(() => ({ error: 'Leaderboard sync failed.' }));
    throw new Error(err.error || 'Leaderboard sync failed.');
  }
  const fn = httpsCallable<Record<string, never>, { recalculated: boolean; uid?: string }>(
    functions,
    'recalculateLeaderboard',
  );
  const out = await fn({});
  return out.data;
}

