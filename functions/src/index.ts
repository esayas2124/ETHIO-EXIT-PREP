import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth, type UserRecord } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';

const app = getApps().length ? getApp() : initializeApp();
const db = getFirestore(app);
const auth = getAuth(app);

const AUTHORIZED_ADMIN_EMAILS = new Set([
  'serekebirhan19@gmail.com',
  'esayashailu1221@gmail.com',
]);

function isAuthorizedAdminToken(token: Record<string, unknown>): boolean {
  if (token.email_verified !== true) return false;
  const email = typeof token.email === 'string' ? token.email.trim().toLowerCase() : '';
  return AUTHORIZED_ADMIN_EMAILS.has(email);
}

function assertValidDocId(value: unknown, label: string): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) {
    throw new HttpsError('invalid-argument', `Valid ${label} is required.`);
  }
  return value;
}

function isValidReceiptUrl(url: unknown, studentId: string): boolean {
  if (typeof url !== 'string' || url.length < 12 || url.length > 500 || url.includes('..')) {
    return false;
  }
  const storageRegex = new RegExp(`^storage:receipts/${studentId}/[a-zA-Z0-9_.\\-]+$`);
  const localRegex = new RegExp(`^/api/files/receipts/${studentId}_[a-zA-Z0-9_.\\-]+$`);
  return storageRegex.test(url) || localRegex.test(url);
}

async function assertEnabledUser(uid: string): Promise<UserRecord> {
  const userRecord = await auth.getUser(uid);
  if (userRecord.disabled) {
    throw new HttpsError('permission-denied', 'Account is disabled.');
  }
  return userRecord;
}

async function assertVerifiedEnabledAdmin(
  authContext: { uid: string; token: Record<string, unknown> } | undefined,
): Promise<{ uid: string; email: string; userRecord: UserRecord }> {
  if (!authContext) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  if (!isAuthorizedAdminToken(authContext.token)) {
    throw new HttpsError(
      'permission-denied',
      'Only verified authorized administrator accounts may perform this operation.',
    );
  }
  const userRecord = await assertEnabledUser(authContext.uid);
  const email = (userRecord.email || '').trim().toLowerCase();
  if (!userRecord.emailVerified || !AUTHORIZED_ADMIN_EMAILS.has(email)) {
    throw new HttpsError(
      'permission-denied',
      'Verified Firebase Authentication administrator account required.',
    );
  }
  return { uid: authContext.uid, email, userRecord };
}

async function computeAndPersistLeaderboard(
  uid: string,
  studentData?: Record<string, unknown>,
): Promise<void> {
  const studentRef = db.collection('students').doc(uid);
  const student =
    studentData ??
    (await studentRef.get().then((snap) => (snap.exists ? snap.data() : undefined)));
  if (!student) return;

  const targetDeptId = String(student.subscribedDepartmentId || student.departmentId || '');
  const targetDeptName = String(
    student.subscribedDepartmentName || student.departmentName || targetDeptId,
  );
  if (!targetDeptId) return;

  const attemptsSnap = await db
    .collection('examAttempts')
    .where('studentId', '==', uid)
    .where('departmentId', '==', targetDeptId)
    .get();

  if (attemptsSnap.empty) {
    return;
  }

  const scores = attemptsSnap.docs.map((d) => Number(d.data().scorePercent || 0));
  const bestScorePercent = Number(Math.max(...scores).toFixed(1));
  const averageScorePercent = Number(
    (scores.reduce((sum, s) => sum + s, 0) / scores.length).toFixed(1),
  );

  const studentCode = String(student.studentCode || '0000');
  const firstName = String(student.fullName || 'Student').trim().split(/\s+/)[0] || 'Student';
  const optIn = Boolean(student.leaderboardOptIn);

  await db.collection('leaderboard').doc(uid).set({
    uid,
    displayName: optIn
      ? `${firstName} (${studentCode.slice(-4)})`.slice(0, 80)
      : `Candidate-${studentCode.slice(-4)}`.slice(0, 80),
    university: String(student.university || '').slice(0, 120),
    departmentId: targetDeptId,
    departmentName: targetDeptName.slice(0, 120),
    bestScorePercent,
    averageScorePercent,
    examsCompleted: scores.length,
    optIn,
    updatedAt: FieldValue.serverTimestamp(),
  });
}

/**
 * Self-provisioning for the two verified authorized administrator emails.
 * Preserves existing custom claims while adding admin & role claims.
 */
export const provisionSelfAdmin = onCall(async (request) => {
  const { uid, email, userRecord } = await assertVerifiedEnabledAdmin(request.auth);

  await auth.setCustomUserClaims(uid, {
    ...(userRecord.customClaims || {}),
    admin: true,
    role: 'super_admin',
  });

  await db
    .collection('admins')
    .doc(uid)
    .set(
      {
        uid,
        email,
        fullName: (userRecord.displayName || 'Platform Administrator').slice(0, 120),
        role: 'super_admin',
        createdAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

  return { provisioned: true, uid, email };
});

/**
 * Synchronize `{ admin: true, role: 'super_admin' }` custom claims and `/admins/{uid}` records
 * for both authorized administrator emails without clobbering unrelated claims.
 */
export const syncAdminCustomClaims = onCall(async (request) => {
  await assertVerifiedEnabledAdmin(request.auth);

  const synced: string[] = [];
  for (const email of AUTHORIZED_ADMIN_EMAILS) {
    try {
      const userRecord = await auth.getUserByEmail(email);
      if (userRecord.emailVerified && !userRecord.disabled) {
        await auth.setCustomUserClaims(userRecord.uid, {
          ...(userRecord.customClaims || {}),
          admin: true,
          role: 'super_admin',
        });
        await db
          .collection('admins')
          .doc(userRecord.uid)
          .set(
            {
              uid: userRecord.uid,
              email,
              fullName: (userRecord.displayName || 'Platform Administrator').slice(0, 120),
              role: 'super_admin',
              createdAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
        synced.push(email);
      }
    } catch {
      // Admin account may not have registered yet
    }
  }
  return { synced };
});

/**
 * Atomic payment approval & student subscription activation.
 * Verifies verified/enabled admin caller, validates 300 ETB pending payment + required receipt,
 * activates ONLY the paying student's matching department, records reviewer email + UID.
 */
export const approvePayment = onCall(async (request) => {
  const { uid: reviewerUid, email: reviewerEmail } = await assertVerifiedEnabledAdmin(request.auth);

  const { paymentId, adminNote } = request.data as {
    paymentId?: string;
    adminNote?: string;
  };
  const safePaymentId = assertValidDocId(paymentId, 'paymentId');
  const safeNote =
    typeof adminNote === 'string' && adminNote.trim().length > 0
      ? adminNote.trim().slice(0, 500)
      : 'Verified and approved.';

  return await db.runTransaction(async (tx) => {
    const paymentRef = db.collection('payments').doc(safePaymentId);
    const paymentSnap = await tx.get(paymentRef);
    if (!paymentSnap.exists) {
      throw new HttpsError('not-found', 'Payment record not found.');
    }
    const payment = paymentSnap.data()!;
    if (payment.status !== 'pending') {
      throw new HttpsError('failed-precondition', 'This payment has already been reviewed.');
    }
    if (Number(payment.amountEtb) !== 300) {
      throw new HttpsError('failed-precondition', 'Subscription payment amount must equal 300 ETB.');
    }

    const studentId = assertValidDocId(payment.studentId, 'studentId');
    const deptId = assertValidDocId(payment.departmentId, 'departmentId');

    if (
      typeof payment.receiptFileName !== 'string' ||
      payment.receiptFileName.trim().length === 0 ||
      !isValidReceiptUrl(payment.receiptUrl, studentId)
    ) {
      throw new HttpsError(
        'failed-precondition',
        'A valid uploaded payment receipt is required before approval.',
      );
    }

    const studentRef = db.collection('students').doc(studentId);
    const deptRef = db.collection('departments').doc(deptId);

    const [studentSnap, deptSnap] = await Promise.all([tx.get(studentRef), tx.get(deptRef)]);
    if (!studentSnap.exists) {
      throw new HttpsError('not-found', 'Target student profile does not exist.');
    }
    if (!deptSnap.exists || deptSnap.data()!.isActive === false) {
      throw new HttpsError('failed-precondition', 'Target payment department does not exist or is inactive.');
    }
    const studentData = studentSnap.data()!;
    if (studentData.subscriptionStatus === 'suspended') {
      throw new HttpsError(
        'failed-precondition',
        'Suspended student accounts cannot be activated via payment approval.',
      );
    }
    if (studentData.departmentId !== deptId) {
      throw new HttpsError(
        'failed-precondition',
        'Payment department does not match student profile department; unauthorized department switch blocked.',
      );
    }
    if (
      studentData.subscriptionStatus === 'active' &&
      studentData.subscribedDepartmentId === deptId
    ) {
      throw new HttpsError(
        'failed-precondition',
        'Student subscription is already active for this department.',
      );
    }

    const canonicalDeptName = String(
      deptSnap.data()!.name || payment.departmentName || deptId,
    ).slice(0, 120);

    tx.update(paymentRef, {
      status: 'approved',
      adminNote: safeNote,
      reviewedBy: reviewerEmail,
      reviewedByUid: reviewerUid,
      reviewedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.update(studentRef, {
      subscriptionStatus: 'active',
      departmentId: deptId,
      departmentName: canonicalDeptName,
      subscribedDepartmentId: deptId,
      subscribedDepartmentName: canonicalDeptName,
      subscriptionActivatedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    const notifId = `ntf_pay_approved_${safePaymentId}`;
    tx.set(db.collection('notifications').doc(notifId), {
      id: notifId,
      recipientUid: studentId,
      title: 'Payment Approved — Subscription Active!',
      message: `Your 300 ETB payment (${String(payment.transactionReference || '')}) was verified by ${reviewerEmail}. Full access to ${canonicalDeptName} is now unlocked.`,
      type: 'subscription',
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });

    return {
      approved: true,
      paymentId: safePaymentId,
      studentId,
      departmentId: deptId,
      subscribedDepartmentId: deptId,
      departmentName: canonicalDeptName,
      status: 'approved' as const,
    };
  });
});

/**
 * Atomic payment rejection & student notification.
 * Preserves existing active subscription if one is already valid.
 */
export const rejectPayment = onCall(async (request) => {
  const { uid: reviewerUid, email: reviewerEmail } = await assertVerifiedEnabledAdmin(request.auth);

  const { paymentId, reason } = request.data as {
    paymentId?: string;
    reason?: string;
  };
  const safePaymentId = assertValidDocId(paymentId, 'paymentId');
  const safeReason =
    typeof reason === 'string' && reason.trim().length > 0
      ? reason.trim().slice(0, 500)
      : 'Transaction reference could not be verified.';

  return await db.runTransaction(async (tx) => {
    const paymentRef = db.collection('payments').doc(safePaymentId);
    const paymentSnap = await tx.get(paymentRef);
    if (!paymentSnap.exists) {
      throw new HttpsError('not-found', 'Payment record not found.');
    }
    const payment = paymentSnap.data()!;
    if (payment.status !== 'pending') {
      throw new HttpsError('failed-precondition', 'This payment has already been processed.');
    }

    const studentId = assertValidDocId(payment.studentId, 'studentId');
    const studentRef = db.collection('students').doc(studentId);
    const studentSnap = await tx.get(studentRef);
    if (!studentSnap.exists) {
      throw new HttpsError('not-found', 'Target student profile not found.');
    }
    const currentStatus = String(studentSnap.data()!.subscriptionStatus || 'none');

    tx.update(paymentRef, {
      status: 'rejected',
      adminNote: safeReason,
      reviewedBy: reviewerEmail,
      reviewedByUid: reviewerUid,
      reviewedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    if (currentStatus !== 'active' && currentStatus !== 'suspended') {
      tx.update(studentRef, {
        subscriptionStatus: 'rejected',
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    const notifId = `ntf_pay_rejected_${safePaymentId}`;
    tx.set(db.collection('notifications').doc(notifId), {
      id: notifId,
      recipientUid: studentId,
      title: 'Payment Verification Rejected',
      message: `Your payment (${String(payment.transactionReference || '')}) was rejected: ${safeReason}. Please submit a valid 300 ETB transaction reference.`,
      type: 'payment',
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });

    return {
      rejected: true,
      paymentId: safePaymentId,
      studentId,
      status: 'rejected' as const,
    };
  });
});

/**
 * Atomic department change request review by verified administrator.
 * Validates target department exists & is active. On approval, clears existing subscription so a
 * fresh 300 ETB payment verification is required for the new department. On rejection, preserves
 * the student's existing subscription unchanged.
 */
export const reviewDepartmentChangeRequest = onCall(async (request) => {
  const { uid: reviewerUid, email: reviewerEmail } = await assertVerifiedEnabledAdmin(request.auth);

  const { requestId, decision, adminNote } = request.data as {
    requestId?: string;
    decision?: 'approved' | 'rejected';
    adminNote?: string;
  };
  const safeReqId = assertValidDocId(requestId, 'requestId');
  if (decision !== 'approved' && decision !== 'rejected') {
    throw new HttpsError('invalid-argument', 'Decision must be approved or rejected.');
  }
  const safeNote = String(adminNote || '').trim().slice(0, 500) || `Request ${decision}.`;

  return await db.runTransaction(async (tx) => {
    const reqRef = db.collection('departmentChangeRequests').doc(safeReqId);
    const reqSnap = await tx.get(reqRef);
    if (!reqSnap.exists) {
      throw new HttpsError('not-found', 'Department change request not found.');
    }
    const reqData = reqSnap.data()!;
    if (reqData.status !== 'pending') {
      throw new HttpsError('failed-precondition', 'Request has already been reviewed.');
    }

    const studentId = assertValidDocId(reqData.studentId, 'studentId');
    const targetDeptId = assertValidDocId(reqData.requestedDepartmentId, 'requestedDepartmentId');
    const studentRef = db.collection('students').doc(studentId);
    const deptRef = db.collection('departments').doc(targetDeptId);

    const [studentSnap, deptSnap] = await Promise.all([tx.get(studentRef), tx.get(deptRef)]);
    if (!studentSnap.exists) {
      throw new HttpsError('not-found', 'Student profile not found.');
    }
    const studentData = studentSnap.data()!;

    let canonicalDeptName = String(reqData.requestedDepartmentName || targetDeptId).slice(0, 120);
    if (decision === 'approved') {
      if (!deptSnap.exists || deptSnap.data()!.isActive === false) {
        throw new HttpsError(
          'failed-precondition',
          'Requested department does not exist or is inactive.',
        );
      }
      if (studentData.departmentId === targetDeptId) {
        throw new HttpsError('failed-precondition', 'Student is already in that department.');
      }
      canonicalDeptName = String(deptSnap.data()!.name || canonicalDeptName).slice(0, 120);
    }

    tx.update(reqRef, {
      status: decision,
      adminNote: safeNote,
      reviewedBy: reviewerEmail,
      reviewedByUid: reviewerUid,
      reviewedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    if (decision === 'approved') {
      tx.update(studentRef, {
        departmentId: targetDeptId,
        departmentName: canonicalDeptName,
        subscriptionStatus: 'none',
        subscribedDepartmentId: null,
        subscribedDepartmentName: null,
        subscriptionActivatedAt: null,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    const notifId = `ntf_dcr_reviewed_${safeReqId}`;
    tx.set(db.collection('notifications').doc(notifId), {
      id: notifId,
      recipientUid: studentId,
      title: `Department Change Request ${decision === 'approved' ? 'Approved' : 'Rejected'}`,
      message:
        decision === 'approved'
          ? `Your department has been switched to ${canonicalDeptName}. Complete a 300 ETB subscription for your new department to unlock content.`
          : `Your request to switch to ${canonicalDeptName} was declined: ${safeNote}`,
      type: 'system',
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });

    return { updated: true, requestId: safeReqId, decision };
  });
});

/**
 * Allows verified administrators to suspend or lift suspension on a student account.
 * Unsuspending restores 'active' ONLY if an approved 300 ETB payment exists for their current
 * department; otherwise restores 'none' (prevents activating unpaid accounts).
 */
export const setStudentAccountSuspension = onCall(async (request) => {
  await assertVerifiedEnabledAdmin(request.auth);

  const { studentId, action, reason } = request.data as {
    studentId?: string;
    action?: 'suspend' | 'unsuspend';
    reason?: string;
  };
  const safeStudentId = assertValidDocId(studentId, 'studentId');
  if (action !== 'suspend' && action !== 'unsuspend') {
    throw new HttpsError('invalid-argument', 'Action must be suspend or unsuspend.');
  }

  return await db.runTransaction(async (tx) => {
    const studentRef = db.collection('students').doc(safeStudentId);
    const studentSnap = await tx.get(studentRef);
    if (!studentSnap.exists) {
      throw new HttpsError('not-found', 'Student profile not found.');
    }
    const studentData = studentSnap.data()!;
    const currentDeptId = String(studentData.departmentId || '');

    let nextStatus: 'suspended' | 'active' | 'none' = 'suspended';
    if (action === 'unsuspend') {
      const approvedSnap = await tx.get(
        db
          .collection('payments')
          .where('studentId', '==', safeStudentId)
          .where('departmentId', '==', currentDeptId)
          .where('status', '==', 'approved')
          .limit(1),
      );
      nextStatus = !approvedSnap.empty && studentData.subscribedDepartmentId === currentDeptId
        ? 'active'
        : 'none';
    }

    tx.update(studentRef, {
      subscriptionStatus: nextStatus,
      updatedAt: FieldValue.serverTimestamp(),
    });

    const notifId = `ntf_status_${safeStudentId}_${Date.now()}`;
    tx.set(db.collection('notifications').doc(notifId), {
      id: notifId,
      recipientUid: safeStudentId,
      title: action === 'suspend' ? 'Account Suspended' : 'Account Suspension Lifted',
      message:
        action === 'suspend'
          ? `Your account has been suspended by an administrator${reason ? `: ${String(reason).slice(0, 200)}` : '.'}`
          : `Your account suspension has been lifted. Current subscription status: ${nextStatus.toUpperCase()}.`,
      type: 'system',
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });

    return { updated: true, studentId: safeStudentId, subscriptionStatus: nextStatus };
  });
});

/**
 * Trusted server-side single-question verification for Practice Mode & Daily Question.
 * Prevents exposing paid question answer keys before the student selects an option.
 */
export const checkPracticeAnswer = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in required.');
  }
  await assertEnabledUser(request.auth.uid);

  const { questionId, selectedOption } = request.data as {
    questionId?: string;
    selectedOption?: number;
  };
  const safeQuestionId = assertValidDocId(questionId, 'questionId');

  if (
    typeof selectedOption !== 'number' ||
    !Number.isInteger(selectedOption) ||
    selectedOption < 0 ||
    selectedOption > 4
  ) {
    throw new HttpsError('invalid-argument', 'Valid selectedOption (0-4) is required.');
  }

  const qSnap = await db.collection('questions').doc(safeQuestionId).get();
  if (!qSnap.exists) {
    throw new HttpsError('not-found', 'Question not found.');
  }
  const qData = qSnap.data()!;
  const optionCount = Array.isArray(qData.options) ? qData.options.length : 4;
  if (selectedOption >= optionCount) {
    throw new HttpsError('invalid-argument', 'Selected option is out of bounds.');
  }

  const isAdminCaller = isAuthorizedAdminToken(request.auth.token);

  if (!isAdminCaller && qData.isDemoSample !== true) {
    const studentSnap = await db.collection('students').doc(request.auth.uid).get();
    const student = studentSnap.data();
    if (
      !student ||
      student.subscriptionStatus !== 'active' ||
      student.subscribedDepartmentId !== qData.departmentId
    ) {
      throw new HttpsError('permission-denied', 'Active subscription required for this department.');
    }
  }

  const keySnap = await db.collection('questionKeys').doc(safeQuestionId).get();
  if (!keySnap.exists && qData.isDemoSample !== true) {
    throw new HttpsError('failed-precondition', 'Question answer key is missing.');
  }
  const keyData = keySnap.exists ? keySnap.data()! : qData;
  if (
    typeof keyData.correctIndex !== 'number' ||
    !Number.isInteger(keyData.correctIndex) ||
    keyData.correctIndex < 0 ||
    keyData.correctIndex >= optionCount
  ) {
    throw new HttpsError('failed-precondition', 'Question answer key is invalid.');
  }
  const correctIndex = Number(keyData.correctIndex);

  return {
    questionId: safeQuestionId,
    isCorrect: selectedOption === correctIndex,
    correctIndex,
    explanation: String(keyData.explanation || ''),
    distractorRationales: Array.isArray(keyData.distractorRationales)
      ? keyData.distractorRationales.map((x: unknown) => String(x))
      : [],
    materialReference:
      typeof keyData.materialReference === 'string' ? keyData.materialReference : null,
  };
});

/**
 * Trusted server-side examination grading & authoritative leaderboard calculator.
 * Rejects duplicate questionIds, derives authoritative passThreshold from mock/department records,
 * grades answers against private /questionKeys inside a transaction, and updates /leaderboard/{uid}.
 */
export const gradeExamSubmission = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  const uid = request.auth.uid;
  await assertEnabledUser(uid);

  const {
    examTitle,
    subject,
    mode,
    mockExamId,
    timeSpentSeconds,
    questionIds,
    selectedAnswers,
  } = request.data as {
    examTitle?: string;
    subject?: string;
    mode?: 'Timed Mock' | 'Practice Mode' | 'Daily Question';
    mockExamId?: string;
    timeSpentSeconds?: number;
    questionIds?: string[];
    selectedAnswers?: number[];
  };

  if (
    !Array.isArray(questionIds) ||
    !Array.isArray(selectedAnswers) ||
    questionIds.length === 0 ||
    questionIds.length > 200 ||
    questionIds.length !== selectedAnswers.length
  ) {
    throw new HttpsError('invalid-argument', 'Valid questionIds and selectedAnswers arrays are required.');
  }

  const safeQuestionIds = questionIds.map((id) => assertValidDocId(id, 'questionId'));
  if (new Set(safeQuestionIds).size !== safeQuestionIds.length) {
    throw new HttpsError(
      'invalid-argument',
      'Duplicate question IDs are not permitted in an exam submission.',
    );
  }
  const safeSelectedAnswers = selectedAnswers.map((ans) => {
    if (typeof ans !== 'number' || !Number.isInteger(ans) || ans < -1 || ans > 4) {
      throw new HttpsError('invalid-argument', 'Selected answers must be integers between -1 and 4.');
    }
    return ans;
  });

  const safeMockId = mockExamId ? assertValidDocId(mockExamId, 'mockExamId') : null;
  const studentRef = db.collection('students').doc(uid);

  const qRefs = safeQuestionIds.map((id) => db.collection('questions').doc(id));
  const kRefs = safeQuestionIds.map((id) => db.collection('questionKeys').doc(id));
  const [qSnaps, kSnaps] = await Promise.all([db.getAll(...qRefs), db.getAll(...kRefs)]);

  const attemptRef = db.collection('examAttempts').doc();
  const attemptId = `att_${attemptRef.id}`;

  return await db.runTransaction(async (tx) => {
    const studentSnap = await tx.get(studentRef);
    if (!studentSnap.exists) {
      throw new HttpsError('failed-precondition', 'Student profile not found.');
    }
    const student = studentSnap.data()!;
    if (student.subscriptionStatus !== 'active' || !student.subscribedDepartmentId) {
      throw new HttpsError('permission-denied', 'Active department subscription required.');
    }

    const deptId = String(student.subscribedDepartmentId);
    const deptName = String(student.subscribedDepartmentName || student.departmentName || deptId);

    const deptSnap = await tx.get(db.collection('departments').doc(deptId));
    const mockSnap = safeMockId
      ? await tx.get(db.collection('mockExams').doc(safeMockId))
      : null;

    let rawThreshold: unknown = deptSnap.exists ? deptSnap.data()!.passThreshold : 50;
    if (mockSnap && mockSnap.exists) {
      const mockData = mockSnap.data()!;
      if (mockData.departmentId !== deptId) {
        throw new HttpsError('permission-denied', 'Mock exam does not belong to your department.');
      }
      if (typeof mockData.passThresholdPercent === 'number') {
        rawThreshold = mockData.passThresholdPercent;
      }
    }
    const safeThreshold = Math.min(90, Math.max(40, Math.round(Number(rawThreshold || 50))));

    const prevAttemptsQuery = db
      .collection('examAttempts')
      .where('studentId', '==', uid)
      .where('departmentId', '==', deptId);
    const prevAttemptsSnap = await tx.get(prevAttemptsQuery);

    let correctCount = 0;
    let incorrectCount = 0;
    let unansweredCount = 0;
    const weakIdsToAdd: string[] = [];
    const reviewKeys: Record<
      string,
      {
        correctIndex: number;
        explanation: string;
        distractorRationales: string[];
        materialReference?: string | null;
      }
    > = {};

    for (let i = 0; i < safeQuestionIds.length; i++) {
      const qId = safeQuestionIds[i];
      const qSnap = qSnaps[i];
      if (!qSnap.exists) {
        throw new HttpsError('not-found', `Question ${qId} not found.`);
      }
      const qData = qSnap.data()!;
      if (qData.departmentId !== deptId && qData.isDemoSample !== true) {
        throw new HttpsError('permission-denied', 'Cross-department question submission blocked.');
      }

      const optionCount = Array.isArray(qData.options) ? qData.options.length : 4;
      const kSnap = kSnaps[i];
      if (!kSnap.exists && qData.isDemoSample !== true) {
        throw new HttpsError('failed-precondition', `Answer key missing for question ${qId}.`);
      }
      const kData = kSnap.exists ? kSnap.data()! : qData;
      if (
        typeof kData.correctIndex !== 'number' ||
        !Number.isInteger(kData.correctIndex) ||
        kData.correctIndex < 0 ||
        kData.correctIndex >= optionCount
      ) {
        throw new HttpsError('failed-precondition', `Invalid answer key for question ${qId}.`);
      }

      const correctIndex = Number(kData.correctIndex);
      const picked = safeSelectedAnswers[i];

      reviewKeys[qId] = {
        correctIndex,
        explanation: String(kData.explanation || ''),
        distractorRationales: Array.isArray(kData.distractorRationales)
          ? kData.distractorRationales.map((x: unknown) => String(x))
          : [],
        materialReference:
          typeof kData.materialReference === 'string' ? kData.materialReference : null,
      };

      if (picked < 0 || picked >= optionCount) {
        unansweredCount++;
        weakIdsToAdd.push(qId);
      } else if (picked === correctIndex) {
        correctCount++;
      } else {
        incorrectCount++;
        weakIdsToAdd.push(qId);
      }
    }

    const totalQuestions = safeQuestionIds.length;
    const scorePercent = Number(((correctCount / totalQuestions) * 100).toFixed(1));
    const passed = scorePercent >= safeThreshold;
    const safeDuration = Math.min(36000, Math.max(0, Math.round(Number(timeSpentSeconds || 0))));
    const safeMode =
      mode === 'Practice Mode' || mode === 'Daily Question' ? mode : 'Timed Mock';
    const cleanTitle = String(examTitle || `${deptName} Examination`).slice(0, 180);

    const attemptPayload = {
      id: attemptId,
      studentId: uid,
      studentName: String(student.fullName || '').slice(0, 120),
      departmentId: deptId,
      departmentName: deptName.slice(0, 120),
      examTitle: cleanTitle,
      subject: String(subject || 'Core Courses').slice(0, 140),
      mode: safeMode,
      totalQuestions,
      correctCount,
      incorrectCount,
      unansweredCount,
      scorePercent,
      passed,
      passThreshold: safeThreshold,
      timeSpentSeconds: safeDuration,
      questionIds: safeQuestionIds,
      selectedAnswers: safeSelectedAnswers,
      gradedByServer: true,
      createdAt: FieldValue.serverTimestamp(),
    };

    const allScores = prevAttemptsSnap.docs.map((d) => Number(d.data().scorePercent || 0));
    allScores.push(scorePercent);
    const bestScorePercent = Number(Math.max(...allScores).toFixed(1));
    const averageScorePercent = Number(
      (allScores.reduce((acc, s) => acc + s, 0) / allScores.length).toFixed(1),
    );

    const mergedWeak = Array.from(
      new Set([
        ...(Array.isArray(student.weakQuestionIds) ? student.weakQuestionIds : []),
        ...weakIdsToAdd,
      ]),
    ).slice(0, 200);

    const studentCode = String(student.studentCode || '0000');
    const firstName = String(student.fullName || 'Student').trim().split(/\s+/)[0] || 'Student';
    const optIn = Boolean(student.leaderboardOptIn);

    tx.set(db.collection('examAttempts').doc(attemptId), attemptPayload);
    tx.update(studentRef, {
      weakQuestionIds: mergedWeak,
      studyStreak: Number(student.studyStreak || 0) + 1,
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.set(db.collection('leaderboard').doc(uid), {
      uid,
      displayName: optIn
        ? `${firstName} (${studentCode.slice(-4)})`.slice(0, 80)
        : `Candidate-${studentCode.slice(-4)}`.slice(0, 80),
      university: String(student.university || '').slice(0, 120),
      departmentId: deptId,
      departmentName: deptName.slice(0, 120),
      bestScorePercent,
      averageScorePercent,
      examsCompleted: allScores.length,
      optIn,
      updatedAt: FieldValue.serverTimestamp(),
    });

    const examNotifId = `ntf_exam_${attemptId}`;
    tx.set(db.collection('notifications').doc(examNotifId), {
      id: examNotifId,
      recipientUid: uid,
      title: `Exam Graded: ${cleanTitle}`,
      message: `Verified score: ${scorePercent}% (${correctCount}/${totalQuestions} correct) — ${passed ? 'PASSED' : 'NEEDS REVIEW'}.`,
      type: 'exam',
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });

    return {
      attempt: {
        ...attemptPayload,
        createdAt: new Date().toISOString(),
      },
      reviewKeys,
    };
  });
});

/**
 * Recalculates /leaderboard/{uid} strictly from verified examAttempts.
 */
export const recalculateLeaderboard = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  await assertEnabledUser(request.auth.uid);

  const { targetUid } = (request.data || {}) as { targetUid?: string };
  const uidToRecalc =
    targetUid && isAuthorizedAdminToken(request.auth.token)
      ? assertValidDocId(targetUid, 'targetUid')
      : request.auth.uid;

  await computeAndPersistLeaderboard(uidToRecalc);
  return { recalculated: true, uid: uidToRecalc };
});

/**
 * Automatic trusted notifications & leaderboard synchronization triggers.
 */
export const onStudentCreated = onDocumentCreated('students/{uid}', async (event) => {
  const data = event.data?.data();
  if (!data) return;

  const uid = event.params.uid;
  const batch = db.batch();
  const welcomeId = `ntf_welcome_${uid}`;
  batch.set(
    db.collection('notifications').doc(welcomeId),
    {
      id: welcomeId,
      recipientUid: uid,
      title: 'Welcome to ETHIO EXIT PREP',
      message: `Account ${data.studentCode || ''} registered for ${data.departmentName || 'your department'}. Verify your email and submit the 300 ETB subscription to unlock full access.`,
      type: 'registration',
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );

  const adminId = `ntf_admin_reg_${uid}`;
  batch.set(
    db.collection('notifications').doc(adminId),
    {
      id: adminId,
      recipientUid: 'ADMIN',
      title: `New Student Registered: ${data.fullName || 'Student'}`,
      message: `${data.fullName || ''} (${data.email || ''}) registered for ${data.departmentName || ''} at ${data.university || ''}.`,
      type: 'registration',
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );

  await batch.commit();
});

export const onStudentUpdated = onDocumentUpdated('students/{uid}', async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  if (!before || !after) return;

  const leaderboardFieldsChanged =
    before.leaderboardOptIn !== after.leaderboardOptIn ||
    before.fullName !== after.fullName ||
    before.university !== after.university ||
    before.subscribedDepartmentId !== after.subscribedDepartmentId;

  if (leaderboardFieldsChanged) {
    await computeAndPersistLeaderboard(event.params.uid, after);
  }
});

export const onPaymentCreated = onDocumentCreated('payments/{paymentId}', async (event) => {
  const data = event.data?.data();
  if (!data) return;

  const paymentId = event.params.paymentId;
  const batch = db.batch();
  const studentNotifId = `ntf_pay_st_${paymentId}`;
  batch.set(
    db.collection('notifications').doc(studentNotifId),
    {
      id: studentNotifId,
      recipientUid: data.studentId,
      title: 'Payment Submitted (Pending Verification)',
      message: `Your 300 ETB payment (${data.transactionReference || ''}) for ${data.departmentName || ''} is pending verification.`,
      type: 'payment',
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );

  const adminNotifId = `ntf_pay_ad_${paymentId}`;
  batch.set(
    db.collection('notifications').doc(adminNotifId),
    {
      id: adminNotifId,
      recipientUid: 'ADMIN',
      title: `Payment Verification Needed: ${data.studentName || 'Student'}`,
      message: `300 ETB via ${data.paymentMethod || ''} (Ref: ${data.transactionReference || ''}) for ${data.departmentName || ''}.`,
      type: 'payment',
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );

  await batch.commit();
});

export const onDeptChangeRequestCreated = onDocumentCreated(
  'departmentChangeRequests/{requestId}',
  async (event) => {
    const data = event.data?.data();
    if (!data) return;

    const notifId = `ntf_dcr_${event.params.requestId}`;
    await db
      .collection('notifications')
      .doc(notifId)
      .set(
        {
          id: notifId,
          recipientUid: 'ADMIN',
          title: `Department Change Request: ${data.studentName || 'Student'}`,
          message: `Requested switch from ${data.currentDepartmentName || ''} to ${data.requestedDepartmentName || ''}.`,
          type: 'system',
          read: false,
          createdAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
  },
);

export const onSupportRequestCreated = onDocumentCreated(
  'supportRequests/{requestId}',
  async (event) => {
    const data = event.data?.data();
    if (!data) return;

    const notifId = `ntf_sup_${event.params.requestId}`;
    await db
      .collection('notifications')
      .doc(notifId)
      .set(
        {
          id: notifId,
          recipientUid: 'ADMIN',
          title: `New Support Ticket: ${String(data.subject || 'Inquiry').slice(0, 120)}`,
          message: `${data.name || 'Student'} (${data.email || ''}) submitted a support request.`,
          type: 'support',
          read: false,
          createdAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
  },
);

export const onSupportRequestUpdated = onDocumentUpdated(
  'supportRequests/{requestId}',
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after || !after.studentId) return;

    if (before.adminReply !== after.adminReply && after.adminReply) {
      const notifId = `ntf_sup_res_${event.params.requestId}`;
      await db.collection('notifications').doc(notifId).set({
        id: notifId,
        recipientUid: after.studentId,
        title: `Support Reply: ${String(after.subject || 'Your Request').slice(0, 120)}`,
        message: String(after.adminReply).slice(0, 750),
        type: 'support',
        read: false,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
  },
);
