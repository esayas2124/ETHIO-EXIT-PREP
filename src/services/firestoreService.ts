import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  deleteDoc,
  where,
  writeBatch,
  onSnapshot,
  Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  AnnouncementItem,
  Department,
  DepartmentChangeRequest,
  ExamAttempt,
  ExamQuestion,
  LeaderboardEntry,
  MockExam,
  NotificationItem,
  PaymentConfig,
  PaymentMethod,
  PaymentRecord,
  ServerReviewKey,
  StudentProfile,
  StudyMaterial,
  SubscriptionStatus,
  SupportRequest,
} from '../types';
import {
  DEFAULT_PAYMENT_CONFIG,
  INITIAL_DEPARTMENTS,
  SEED_MOCK_EXAMS,
  SEED_QUESTIONS,
  SEED_STUDY_MATERIALS,
} from '../data/ethiopiaCatalog';

function makeId(prefix: string): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
  return `${prefix}_${rand}`;
}

export function normalizeRefKey(rawRef: string): string {
  return rawRef
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_');
}

export function generateStudentCode(): string {
  const digits = Math.floor(100000 + Math.random() * 900000);
  return `EEP-2026-${digits}`;
}

// ---------------------------------------------------------------------------
// Public & Config Reads
// ---------------------------------------------------------------------------
export async function loadDepartments(): Promise<Department[]> {
  try {
    const q = query(collection(db, 'departments'), limit(100));
    const snap = await getDocs(q);
    if (snap.empty) {
      return INITIAL_DEPARTMENTS.map((d) => ({ ...d, updatedAt: null }));
    }
    return snap.docs
      .map((d) => d.data() as Department)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'departments');
  }
}

export async function loadDemoQuestions(): Promise<ExamQuestion[]> {
  try {
    const q = query(
      collection(db, 'questions'),
      where('isDemoSample', '==', true),
      limit(10),
    );
    const snap = await getDocs(q);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as ExamQuestion);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'questions');
  }
}

export async function loadPaymentConfig(): Promise<PaymentConfig> {
  try {
    const snap = await getDoc(doc(db, 'config', 'payment'));
    if (!snap.exists()) {
      return DEFAULT_PAYMENT_CONFIG;
    }
    return snap.data() as PaymentConfig;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'config/payment');
  }
}

export async function updatePaymentConfig(config: Omit<PaymentConfig, 'updatedAt'>): Promise<void> {
  try {
    await setDoc(doc(db, 'config', 'payment'), {
      ...config,
      subscriptionFeeEtb: 300,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'config/payment');
  }
}

// ---------------------------------------------------------------------------
// Student Profiles & Notifications
// ---------------------------------------------------------------------------
export async function getStudentProfile(uid: string): Promise<StudentProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'students', uid));
    return snap.exists() ? (snap.data() as StudentProfile) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `students/${uid}`);
  }
}

export function subscribeStudentProfile(
  uid: string,
  onData: (profile: StudentProfile | null) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'students', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as StudentProfile) : null);
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, `students/${uid}`);
    },
  );
}


export async function createStudentProfile(input: {
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  university: string;
  college: string;
  departmentId: string;
  departmentName: string;
  graduationYear: number;
}): Promise<StudentProfile> {
  const currentUser = auth.currentUser;

  // 1. Require an authenticated account.
  if (!currentUser) {
    throw new Error('Please sign in before creating your student profile.');
  }

  // 2. Refresh the Firebase user to obtain the latest verification status.
  await currentUser.reload();

  if (!currentUser.emailVerified) {
    throw new Error(
      'Please verify your email address before creating your student profile.'
    );
  }

  // 3. Ensure the profile belongs to the signed-in account.
  if (currentUser.uid !== input.uid) {
    throw new Error('Your account does not match this student profile.');
  }

  // 4. Ensure the supplied email matches the verified account.
  const verifiedEmail = currentUser.email?.trim().toLowerCase();
  const suppliedEmail = input.email.trim().toLowerCase();

  if (!verifiedEmail || verifiedEmail !== suppliedEmail) {
    throw new Error(
      'The email address does not match your verified Firebase account.'
    );
  }

  // 5. Refresh the ID token so Firestore receives the latest
  // email_verified claim.
  await currentUser.getIdToken(true);

  // 6. Validate required profile information.
  const fullName = input.fullName.trim();
  const phone = input.phone.trim();
  const university = input.university.trim();
  const college = input.college.trim();
  const departmentName = input.departmentName.trim();
  const graduationYear = Number(input.graduationYear);

  if (
    !fullName ||
    !phone ||
    !university ||
    !college ||
    !departmentName ||
    !input.departmentId ||
    !Number.isInteger(graduationYear) ||
    graduationYear < 2020 ||
    graduationYear > 2035
  ) {
    throw new Error('Please provide valid and complete student information (graduation year 2020–2035).');
  }

  const studentRef = doc(db, 'students', currentUser.uid);

  try {
    // 7. Generate the student profile.
    const studentCode = generateStudentCode();

    const payload = {
      uid: currentUser.uid,
      studentCode,
      fullName: fullName.slice(0, 120),
      email: verifiedEmail,
      phone: phone.slice(0, 30),
      university: university.slice(0, 140),
      college: college.slice(0, 140),
      departmentId: input.departmentId,
      departmentName: departmentName.slice(0, 120),
      graduationYear,
      subscriptionStatus: 'none' as SubscriptionStatus,
      subscribedDepartmentId: null,
      subscribedDepartmentName: null,
      studyStreak: 1,
      dailyGoalQuestions: 20,
      bookmarkedQuestionIds: [],
      weakQuestionIds: [],
      leaderboardOptIn: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    // 8. Use a transaction to prevent duplicate profile creation.
    await runTransaction(db, async (transaction) => {
      const existingProfile = await transaction.get(studentRef);

      if (existingProfile.exists()) {
        throw new Error(
          'A student profile already exists for this account.'
        );
      }

      transaction.set(studentRef, payload);
    });

    return {
      ...payload,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  } catch (err) {
    if (
      err instanceof Error &&
      err.message === 'A student profile already exists for this account.'
    ) {
      throw err;
    }

    handleFirestoreError(
      err,
      OperationType.CREATE,
      `students/${currentUser.uid}`
    );
  }
}


export async function updateStudentPreferences(
  uid: string,
  updates: Partial<
    Pick<
      StudentProfile,
      | 'fullName'
      | 'phone'
      | 'university'
      | 'college'
      | 'graduationYear'
      | 'dailyGoalQuestions'
      | 'bookmarkedQuestionIds'
      | 'leaderboardOptIn'
    >
  >,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'students', uid), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `students/${uid}`);
  }
}

// ---------------------------------------------------------------------------
// Payments & Subscriptions (Atomic Duplicate Reference Protection)
// ---------------------------------------------------------------------------
export async function submitSubscriptionPayment(input: {
  student: StudentProfile;
  paymentMethod: PaymentMethod;
  transactionReference: string;
  payerName: string;
  receiptFileName: string;
  receiptUrl: string;
}): Promise<PaymentRecord> {
  const refKey = normalizeRefKey(input.transactionReference);
  if (refKey.length < 4) {
    throw new Error('Transaction reference must be at least 4 alphanumeric characters.');
  }

  const receiptFileName = input.receiptFileName.trim().slice(0, 200);
  const receiptUrl = input.receiptUrl.trim().slice(0, 500);
  if (!receiptFileName || !receiptUrl) {
    throw new Error('A valid uploaded payment receipt (PNG, JPG, WEBP, or PDF) is required.');
  }

  const paymentId = makeId('pay');
  const paymentDoc = {
    id: paymentId,
    studentId: input.student.uid,
    studentCode: input.student.studentCode,
    studentName: input.student.fullName.slice(0, 120),
    studentEmail: input.student.email.slice(0, 160),
    departmentId: input.student.departmentId,
    departmentName: input.student.departmentName.slice(0, 120),
    amountEtb: 300,
    paymentMethod: input.paymentMethod,
    transactionReference: input.transactionReference.trim().slice(0, 80),
    refKey,
    payerName: input.payerName.trim().slice(0, 120),
    receiptFileName,
    receiptUrl,
    status: 'pending' as const,
    adminNote: null,
    reviewedBy: null,
    reviewedByUid: null,
    reviewedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'payments', paymentId), paymentDoc);
    batch.set(doc(db, 'paymentRefs', refKey), {
      refKey,
      paymentId,
      studentId: input.student.uid,
      createdAt: serverTimestamp(),
    });

    if (input.student.subscriptionStatus === 'none' || input.student.subscriptionStatus === 'rejected') {
      batch.update(doc(db, 'students', input.student.uid), {
        subscriptionStatus: 'pending',
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return { ...paymentDoc, createdAt: new Date(), updatedAt: new Date() };
  } catch (err: any) {
    const code = err?.code || '';
    const msg = err instanceof Error ? err.message : String(err);
    if (
      code === 'permission-denied' ||
      code === 'already-exists' ||
      msg.includes('Missing or insufficient permissions')
    ) {
      throw new Error(
        'This transaction reference may already have been submitted (duplicate references are blocked), or payment validation failed.',
      );
    }
    handleFirestoreError(err, OperationType.WRITE, `payments/${paymentId}`);
  }
}

function extractEpochMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as any).toMillis === 'function') {
    return Number((ts as any).toMillis()) || 0;
  }
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    return Number((ts as any).seconds || 0) * 1000;
  }
  return 0;
}

export async function loadStudentPayments(uid: string): Promise<PaymentRecord[]> {
  try {
    const q = query(collection(db, 'payments'), where('studentId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as PaymentRecord)
      .sort((a, b) => extractEpochMs(b.createdAt) - extractEpochMs(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'payments');
  }
}

// ---------------------------------------------------------------------------
// Department Change Requests
// ---------------------------------------------------------------------------
export async function submitDepartmentChangeRequest(input: {
  student: StudentProfile;
  requestedDepartmentId: string;
  requestedDepartmentName: string;
  reason: string;
}): Promise<string> {
  const reqId = makeId('dcr');
  try {
    await setDoc(doc(db, 'departmentChangeRequests', reqId), {
      id: reqId,
      studentId: input.student.uid,
      studentName: input.student.fullName,
      studentEmail: input.student.email,
      currentDepartmentId: input.student.departmentId,
      currentDepartmentName: input.student.departmentName,
      requestedDepartmentId: input.requestedDepartmentId,
      requestedDepartmentName: input.requestedDepartmentName,
      reason: input.reason.trim().slice(0, 600),
      status: 'pending',
      adminNote: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return reqId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `departmentChangeRequests/${reqId}`);
  }
}

export async function loadStudentDeptChangeRequests(uid: string): Promise<DepartmentChangeRequest[]> {
  try {
    const q = query(
      collection(db, 'departmentChangeRequests'),
      where('studentId', '==', uid),
      limit(20),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DepartmentChangeRequest);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'departmentChangeRequests');
  }
}

// ---------------------------------------------------------------------------
// Department-Protected Study Materials, Questions & Mock Exams
// ---------------------------------------------------------------------------
export async function loadDepartmentMaterials(departmentId: string): Promise<StudyMaterial[]> {
  try {
    const q = query(
      collection(db, 'studyMaterials'),
      where('departmentId', '==', departmentId),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as StudyMaterial);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'studyMaterials');
  }
}

export async function loadDepartmentQuestions(departmentId: string): Promise<ExamQuestion[]> {
  try {
    const q = query(
      collection(db, 'questions'),
      where('departmentId', '==', departmentId),
      limit(200),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ExamQuestion);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'questions');
  }
}

export async function loadDepartmentMockExams(departmentId: string): Promise<MockExam[]> {
  try {
    const q = query(
      collection(db, 'mockExams'),
      where('departmentId', '==', departmentId),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as MockExam);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'mockExams');
  }
}

// ---------------------------------------------------------------------------
// Exam Attempts & Privacy-Controlled Leaderboard (Read-Only from Client)
// ---------------------------------------------------------------------------
export async function loadStudentAttempts(uid: string): Promise<ExamAttempt[]> {
  try {
    const q = query(collection(db, 'examAttempts'), where('studentId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as ExamAttempt)
      .sort((a, b) => extractEpochMs(a.createdAt) - extractEpochMs(b.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'examAttempts');
  }
}

export async function loadDepartmentLeaderboard(departmentId: string): Promise<LeaderboardEntry[]> {
  try {
    const q = query(
      collection(db, 'leaderboard'),
      where('optIn', '==', true),
      where('departmentId', '==', departmentId),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as LeaderboardEntry)
      .sort((a, b) => b.bestScorePercent - a.bestScorePercent);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Notifications, Announcements & Support
// ---------------------------------------------------------------------------
export async function loadNotifications(recipientUid: string): Promise<NotificationItem[]> {
  try {
    const q = query(
      collection(db, 'notifications'),
      where('recipientUid', '==', recipientUid),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as NotificationItem)
      .sort((a, b) => extractEpochMs(b.createdAt) - extractEpochMs(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'notifications');
  }
}

export async function markNotificationRead(id: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', id), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
  }
}

export async function loadAnnouncements(
  subscribedDeptId?: string | null,
  isAdmin = false,
): Promise<AnnouncementItem[]> {
  try {
    if (isAdmin) {
      const snap = await getDocs(query(collection(db, 'announcements'), limit(40)));
      return snap.docs.map((d) => d.data() as AnnouncementItem);
    }

    const queries = [
      getDocs(
        query(collection(db, 'announcements'), where('departmentId', '==', 'ALL'), limit(30)),
      ),
    ];
    if (subscribedDeptId) {
      queries.push(
        getDocs(
          query(
            collection(db, 'announcements'),
            where('departmentId', '==', subscribedDeptId),
            limit(30),
          ),
        ),
      );
    }

    const snaps = await Promise.all(queries);
    const byId = new Map<string, AnnouncementItem>();
    for (const snap of snaps) {
      for (const docSnap of snap.docs) {
        const item = docSnap.data() as AnnouncementItem;
        byId.set(item.id || docSnap.id, item);
      }
    }
    return Array.from(byId.values()).sort(
      (a, b) => extractEpochMs(b.createdAt) - extractEpochMs(a.createdAt),
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'announcements');
  }
}

export async function createSupportRequest(input: {
  studentId?: string;
  name: string;
  email: string;
  departmentName?: string;
  subject: string;
  message: string;
}): Promise<void> {
  const reqId = makeId('sup');
  try {
    await setDoc(doc(db, 'supportRequests', reqId), {
      id: reqId,
      studentId: input.studentId || null,
      name: input.name.trim().slice(0, 120),
      email: input.email.trim().slice(0, 160),
      departmentName: input.departmentName?.slice(0, 120) || 'General',
      subject: input.subject.trim().slice(0, 200),
      message: input.message.trim().slice(0, 2000),
      status: 'open',
      adminReply: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `supportRequests/${reqId}`);
  }
}

export async function loadStudentSupportRequests(uid: string): Promise<SupportRequest[]> {
  try {
    const q = query(collection(db, 'supportRequests'), where('studentId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SupportRequest);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'supportRequests');
  }
}

// ---------------------------------------------------------------------------
// Administrator Operations
// ---------------------------------------------------------------------------
export async function adminLoadAllStudents(): Promise<StudentProfile[]> {
  try {
    const snap = await getDocs(query(collection(db, 'students'), limit(300)));
    return snap.docs.map((d) => d.data() as StudentProfile);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'students');
  }
}

export async function adminLoadAllPayments(): Promise<PaymentRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'payments'), limit(300)));
    return snap.docs.map((d) => d.data() as PaymentRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'payments');
  }
}

export async function adminLoadAllDeptChangeRequests(): Promise<DepartmentChangeRequest[]> {
  try {
    const snap = await getDocs(query(collection(db, 'departmentChangeRequests'), limit(100)));
    return snap.docs.map((d) => d.data() as DepartmentChangeRequest);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'departmentChangeRequests');
  }
}

export async function adminLoadAllMaterials(): Promise<StudyMaterial[]> {
  try {
    const snap = await getDocs(query(collection(db, 'studyMaterials'), limit(300)));
    return snap.docs.map((d) => d.data() as StudyMaterial);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'studyMaterials');
  }
}

export async function adminLoadAllQuestions(): Promise<ExamQuestion[]> {
  try {
    const [qSnap, keySnap] = await Promise.all([
      getDocs(query(collection(db, 'questions'), limit(400))),
      getDocs(query(collection(db, 'questionKeys'), limit(400))),
    ]);
    const keyMap = new Map<string, ServerReviewKey>();
    for (const d of keySnap.docs) {
      keyMap.set(d.id, d.data() as ServerReviewKey);
    }
    return qSnap.docs.map((d) => {
      const q = d.data() as ExamQuestion;
      const key = keyMap.get(q.id || d.id);
      if (!key) return q;
      return {
        ...q,
        correctIndex: key.correctIndex,
        explanation: key.explanation,
        distractorRationales: key.distractorRationales || [],
        materialReference: q.materialReference || key.materialReference || undefined,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'questions');
  }
}

export async function adminLoadAllMockExams(): Promise<MockExam[]> {
  try {
    const snap = await getDocs(query(collection(db, 'mockExams'), limit(100)));
    return snap.docs.map((d) => d.data() as MockExam);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'mockExams');
  }
}

export async function adminLoadAllAttempts(): Promise<ExamAttempt[]> {
  try {
    const snap = await getDocs(query(collection(db, 'examAttempts'), limit(200)));
    return snap.docs.map((d) => d.data() as ExamAttempt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'examAttempts');
  }
}

export async function adminLoadAllSupportRequests(): Promise<SupportRequest[]> {
  try {
    const snap = await getDocs(query(collection(db, 'supportRequests'), limit(100)));
    return snap.docs.map((d) => d.data() as SupportRequest);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'supportRequests');
  }
}

// Payment approvals/rejections, department change reviews, and student suspension updates
// are strictly executed through trusted backend Admin SDK endpoints/Cloud Functions.

export async function adminCreateMaterial(
  input: Omit<StudyMaterial, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<string> {
  const id = makeId('mat');
  try {
    await setDoc(doc(db, 'studyMaterials', id), {
      ...input,
      id,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `studyMaterials/${id}`);
  }
}

export async function adminDeleteMaterial(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'studyMaterials', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `studyMaterials/${id}`);
  }
}

function splitQuestionAndKey(
  id: string,
  item: Omit<ExamQuestion, 'id' | 'createdAt'>,
): {
  questionDoc: Record<string, unknown>;
  keyDoc: Record<string, unknown> | null;
} {
  if (item.isDemoSample) {
    return {
      questionDoc: {
        ...item,
        id,
        correctIndex: Number(item.correctIndex ?? 0),
        explanation: String(item.explanation || 'See explanation in study notes.'),
        distractorRationales: Array.isArray(item.distractorRationales)
          ? item.distractorRationales
          : [],
        createdAt: serverTimestamp(),
      },
      keyDoc: null,
    };
  }

  const {
    correctIndex,
    explanation,
    distractorRationales,
    ...publicPromptFields
  } = item;

  return {
    questionDoc: {
      ...publicPromptFields,
      id,
      createdAt: serverTimestamp(),
    },
    keyDoc: {
      id,
      departmentId: item.departmentId,
      correctIndex: Number(correctIndex ?? 0),
      explanation: String(explanation || 'Review the department study notes for this topic.'),
      distractorRationales: Array.isArray(distractorRationales) ? distractorRationales : [],
      materialReference: item.materialReference || null,
      createdAt: serverTimestamp(),
    },
  };
}

export async function adminCreateQuestion(
  input: Omit<ExamQuestion, 'id' | 'createdAt'>,
): Promise<string> {
  const id = makeId('q');
  const { questionDoc, keyDoc } = splitQuestionAndKey(id, input);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'questions', id), questionDoc);
    if (keyDoc) {
      batch.set(doc(db, 'questionKeys', id), keyDoc);
    }
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `questions/${id}`);
  }
}

export async function adminBulkCreateQuestions(
  items: Omit<ExamQuestion, 'id' | 'createdAt'>[],
): Promise<number> {
  let count = 0;
  const chunkSize = 200; // 2 writes per non-demo question = max 400 writes per batch
  for (let i = 0; i < items.length; i += chunkSize) {
    const chunk = items.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const item of chunk) {
      const id = makeId('q');
      const { questionDoc, keyDoc } = splitQuestionAndKey(id, item);
      batch.set(doc(db, 'questions', id), questionDoc);
      if (keyDoc) {
        batch.set(doc(db, 'questionKeys', id), keyDoc);
      }
      count += 1;
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'questions');
    }
  }
  return count;
}

export async function adminDeleteQuestion(id: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'questions', id));
    batch.delete(doc(db, 'questionKeys', id));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `questions/${id}`);
  }
}

export async function adminCreateMockExam(
  input: Omit<MockExam, 'id' | 'createdAt'>,
): Promise<string> {
  const id = makeId('mock');
  try {
    await setDoc(doc(db, 'mockExams', id), {
      ...input,
      id,
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `mockExams/${id}`);
  }
}

export async function adminCreateAnnouncement(input: {
  title: string;
  message: string;
  departmentId: string;
  departmentName?: string;
  createdBy: string;
}): Promise<void> {
  const id = makeId('ann');
  try {
    if (input.departmentId !== 'ALL') {
      const deptRef = doc(db, 'departments', input.departmentId);
      const deptSnap = await getDoc(deptRef);
      if (!deptSnap.exists()) {
        const seedDept = INITIAL_DEPARTMENTS.find((d) => d.id === input.departmentId);
        if (!seedDept) {
          throw new Error('Selected department does not exist.');
        }
        await setDoc(deptRef, { ...seedDept, updatedAt: serverTimestamp() });
      }
    }

    await setDoc(doc(db, 'announcements', id), {
      ...input,
      id,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `announcements/${id}`);
  }
}

export async function adminRespondSupportRequest(
  id: string,
  status: 'open' | 'in_review' | 'resolved',
  adminReply: string,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'supportRequests', id), {
      status,
      adminReply: adminReply.trim().slice(0, 2000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `supportRequests/${id}`);
  }
}

// Seeds departments, payment config, and curriculum-aligned study materials/questions/mock exams
// Called by Administrator (idempotent, preserves existing records)
export async function adminSeedPlatformCatalog(): Promise<{ seededCount: number }> {
  let batch = writeBatch(db);
  let ops = 0;
  let total = 0;

  const commitIfNeeded = async () => {
    if (ops >= 350) {
      await batch.commit();
      batch = writeBatch(db);
      ops = 0;
    }
  };

  try {
    // 1. Seed Payment Config if missing
    const payCfgSnap = await getDoc(doc(db, 'config', 'payment'));
    if (!payCfgSnap.exists()) {
      batch.set(doc(db, 'config', 'payment'), {
        ...DEFAULT_PAYMENT_CONFIG,
        updatedAt: serverTimestamp(),
      });
      ops++;
      total++;
    }

    // 2. Seed all 27+ departments
    for (const dept of INITIAL_DEPARTMENTS) {
      batch.set(
        doc(db, 'departments', dept.id),
        { ...dept, updatedAt: serverTimestamp() },
        { merge: true },
      );
      ops++;
      total++;
      await commitIfNeeded();
    }

    // 3. Seed starter Study Materials (plus baseline study guides for departments without explicit custom seed)
    const explicitMatDepts = new Set(SEED_STUDY_MATERIALS.map((m) => m.departmentId));
    for (const mat of SEED_STUDY_MATERIALS) {
      batch.set(
        doc(db, 'studyMaterials', mat.id),
        { ...mat, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
        { merge: true },
      );
      ops++;
      total++;
      await commitIfNeeded();
    }

    for (const dept of INITIAL_DEPARTMENTS) {
      if (!explicitMatDepts.has(dept.id)) {
        const matId = `mat_${dept.id}_core_blueprint`;
        batch.set(
          doc(db, 'studyMaterials', matId),
          {
            id: matId,
            departmentId: dept.id,
            departmentName: dept.name,
            subject: dept.coreCourses[0] || `${dept.name} Core`,
            category: 'Course Review',
            sourceType: 'University Material',
            title: `${dept.name} Exit Exam Competency Blueprint & Core Review`,
            description: `Comprehensive study roadmap covering ${dept.coreCourses.join(', ')} for Ethiopian university ${dept.name} exit exam candidates.`,
            contentBody: `Core Exit Exam Focus Areas for ${dept.name}:\n\n${dept.coreCourses
              .map(
                (course, idx) =>
                  `${idx + 1}. ${course}: Review foundational principles, analytical problem-solving frameworks, applied case scenarios, and standard definitions expected under the national competency framework.`,
              )
              .join('\n')}\n\nRecommended Exam Strategy:\n- Allocate ${dept.examDurationMinutes} minutes carefully across sections.\n- Target at least ${dept.passThreshold}% accuracy in timed mocks before sitting the official exam.`,
            keyConcepts: dept.coreCourses.slice(0, 6),
            year: 2025,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
        ops++;
        total++;
        await commitIfNeeded();
      }
    }

    // 4. Seed Questions + baseline practice questions (paid questions isolate keys into /questionKeys)
    const explicitQDepts = new Set(SEED_QUESTIONS.map((q) => q.departmentId));
    for (const qItem of SEED_QUESTIONS) {
      const { questionDoc, keyDoc } = splitQuestionAndKey(qItem.id, qItem);
      batch.set(doc(db, 'questions', qItem.id), questionDoc);
      ops++;
      total++;
      if (keyDoc) {
        batch.set(doc(db, 'questionKeys', qItem.id), keyDoc);
        ops++;
        total++;
      }
      await commitIfNeeded();
    }

    for (const dept of INITIAL_DEPARTMENTS) {
      if (!explicitQDepts.has(dept.id)) {
        const qId = `q_${dept.id}_starter_1`;
        const starterItem: Omit<ExamQuestion, 'id' | 'createdAt'> = {
          departmentId: dept.id,
          departmentName: dept.name,
          subject: dept.coreCourses[0] || dept.name,
          topic: 'Core Competency',
          difficulty: 'Exit Exam Standard',
          sourceType: 'Original Practice Material',
          questionText: `In Ethiopian undergraduate ${dept.name} curriculum synthesis, which approach best integrates ${dept.coreCourses[0]} with ${dept.coreCourses[1] || 'applied research methods'} during exit exam case analysis?`,
          options: [
            'Linking foundational theoretical assumptions with empirical or practical validation criteria',
            'Relying solely on rote memorization without checking boundary conditions',
            'Ignoring problem constraints and applying unverified heuristics',
            'Omitting quantitative or doctrinal evidence from final conclusions',
          ],
          correctIndex: 0,
          explanation: `Competency-based exit examinations in ${dept.name} evaluate how well candidates connect core principles in ${dept.coreCourses[0]} with rigorous verification and real-world application.`,
          distractorRationales: [
            'Correct: Integrates theory with empirical/practical validation.',
            'Incorrect: Exit exams assess applied analysis rather than isolated memorization.',
            'Incorrect: Ignoring constraints leads to invalid conclusions.',
            'Incorrect: Evidence-backed reasoning is central to undergraduate mastery.',
          ],
          relatedConcepts: dept.coreCourses.slice(0, 3),
          materialReference: `${dept.name} Exit Exam Competency Blueprint & Core Review`,
          isDemoSample: false,
        };
        const { questionDoc, keyDoc } = splitQuestionAndKey(qId, starterItem);
        batch.set(doc(db, 'questions', qId), questionDoc);
        ops++;
        total++;
        if (keyDoc) {
          batch.set(doc(db, 'questionKeys', qId), keyDoc);
          ops++;
          total++;
        }
        await commitIfNeeded();
      }
    }

    // 5. Seed Mock Exams
    for (const mock of SEED_MOCK_EXAMS) {
      batch.set(
        doc(db, 'mockExams', mock.id),
        { ...mock, createdAt: serverTimestamp() },
        { merge: true },
      );
      ops++;
      total++;
      await commitIfNeeded();
    }

    for (const dept of INITIAL_DEPARTMENTS) {
      const hasExplicitMock = SEED_MOCK_EXAMS.some((m) => m.departmentId === dept.id);
      if (!hasExplicitMock) {
        const mId = `mock_${dept.id}_weekly`;
        batch.set(
          doc(db, 'mockExams', mId),
          {
            id: mId,
            departmentId: dept.id,
            departmentName: dept.name,
            title: `${dept.name} Weekly Readiness Mock`,
            subject: 'All Core Courses',
            description: `Timed practice examination for ${dept.name} exit exam candidates.`,
            difficulty: 'Mixed',
            questionCount: 10,
            durationMinutes: 30,
            passThresholdPercent: dept.passThreshold,
            isWeeklyMock: true,
            createdAt: serverTimestamp(),
          },
          { merge: true },
        );
        ops++;
        total++;
        await commitIfNeeded();
      }
    }

    if (ops > 0) {
      await batch.commit();
    }
    return { seededCount: total };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'catalog_seed');
  }
}
