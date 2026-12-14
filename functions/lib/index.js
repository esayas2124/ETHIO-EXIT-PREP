"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.onSupportRequestUpdated = exports.onSupportRequestCreated = exports.onDeptChangeRequestCreated = exports.onPaymentCreated = exports.onStudentUpdated = exports.onStudentCreated = exports.recalculateLeaderboard = exports.gradeExamSubmission = exports.checkPracticeAnswer = exports.setStudentAccountSuspension = exports.reviewDepartmentChangeRequest = exports.rejectPayment = exports.approvePayment = exports.syncAdminCustomClaims = exports.provisionSelfAdmin = void 0;
const app_1 = require("firebase-admin/app");
const auth_1 = require("firebase-admin/auth");
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const firestore_2 = require("firebase-functions/v2/firestore");
const app = (0, app_1.getApps)().length ? (0, app_1.getApp)() : (0, app_1.initializeApp)();
const db = (0, firestore_1.getFirestore)(app);
const auth = (0, auth_1.getAuth)(app);
const AUTHORIZED_ADMIN_EMAILS = new Set([
    'serekebirhan19@gmail.com',
    'esayashailu1221@gmail.com',
]);
function isAuthorizedAdminToken(token) {
    if (token.email_verified !== true)
        return false;
    const email = typeof token.email === 'string' ? token.email.trim().toLowerCase() : '';
    return AUTHORIZED_ADMIN_EMAILS.has(email);
}
function assertValidDocId(value, label) {
    if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) {
        throw new https_1.HttpsError('invalid-argument', `Valid ${label} is required.`);
    }
    return value;
}
function isValidReceiptUrl(url, studentId) {
    if (typeof url !== 'string' || url.length < 12 || url.length > 500 || url.includes('..')) {
        return false;
    }
    const storageRegex = new RegExp(`^storage:receipts/${studentId}/[a-zA-Z0-9_.\\-]+$`);
    const localRegex = new RegExp(`^/api/files/receipts/${studentId}_[a-zA-Z0-9_.\\-]+$`);
    return storageRegex.test(url) || localRegex.test(url);
}
async function assertEnabledUser(uid) {
    const userRecord = await auth.getUser(uid);
    if (userRecord.disabled) {
        throw new https_1.HttpsError('permission-denied', 'Account is disabled.');
    }
    return userRecord;
}
async function assertVerifiedEnabledAdmin(authContext) {
    if (!authContext) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication required.');
    }
    if (!isAuthorizedAdminToken(authContext.token)) {
        throw new https_1.HttpsError('permission-denied', 'Only verified authorized administrator accounts may perform this operation.');
    }
    const userRecord = await assertEnabledUser(authContext.uid);
    const email = (userRecord.email || '').trim().toLowerCase();
    if (!userRecord.emailVerified || !AUTHORIZED_ADMIN_EMAILS.has(email)) {
        throw new https_1.HttpsError('permission-denied', 'Verified Firebase Authentication administrator account required.');
    }
    return { uid: authContext.uid, email, userRecord };
}
async function computeAndPersistLeaderboard(uid, studentData) {
    const studentRef = db.collection('students').doc(uid);
    const student = studentData ??
        (await studentRef.get().then((snap) => (snap.exists ? snap.data() : undefined)));
    if (!student)
        return;
    const targetDeptId = String(student.subscribedDepartmentId || student.departmentId || '');
    const targetDeptName = String(student.subscribedDepartmentName || student.departmentName || targetDeptId);
    if (!targetDeptId)
        return;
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
    const averageScorePercent = Number((scores.reduce((sum, s) => sum + s, 0) / scores.length).toFixed(1));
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
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    });
}
/**
 * Self-provisioning for the two verified authorized administrator emails.
 * Preserves existing custom claims while adding admin & role claims.
 */
exports.provisionSelfAdmin = (0, https_1.onCall)(async (request) => {
    const { uid, email, userRecord } = await assertVerifiedEnabledAdmin(request.auth);
    await auth.setCustomUserClaims(uid, {
        ...(userRecord.customClaims || {}),
        admin: true,
        role: 'super_admin',
    });
    await db
        .collection('admins')
        .doc(uid)
        .set({
        uid,
        email,
        fullName: (userRecord.displayName || 'Platform Administrator').slice(0, 120),
        role: 'super_admin',
        createdAt: firestore_1.FieldValue.serverTimestamp(),
    }, { merge: true });
    return { provisioned: true, uid, email };
});
/**
 * Synchronize `{ admin: true, role: 'super_admin' }` custom claims and `/admins/{uid}` records
 * for both authorized administrator emails without clobbering unrelated claims.
 */
exports.syncAdminCustomClaims = (0, https_1.onCall)(async (request) => {
    await assertVerifiedEnabledAdmin(request.auth);
    const synced = [];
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
                    .set({
                    uid: userRecord.uid,
                    email,
                    fullName: (userRecord.displayName || 'Platform Administrator').slice(0, 120),
                    role: 'super_admin',
                    createdAt: firestore_1.FieldValue.serverTimestamp(),
                }, { merge: true });
                synced.push(email);
            }
        }
        catch {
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
exports.approvePayment = (0, https_1.onCall)(async (request) => {
    const { uid: reviewerUid, email: reviewerEmail } = await assertVerifiedEnabledAdmin(request.auth);
    const { paymentId, adminNote } = request.data;
    const safePaymentId = assertValidDocId(paymentId, 'paymentId');
    const safeNote = typeof adminNote === 'string' && adminNote.trim().length > 0
        ? adminNote.trim().slice(0, 500)
        : 'Verified and approved.';
    return await db.runTransaction(async (tx) => {
        const paymentRef = db.collection('payments').doc(safePaymentId);
        const paymentSnap = await tx.get(paymentRef);
        if (!paymentSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Payment record not found.');
        }
        const payment = paymentSnap.data();
        if (payment.status !== 'pending') {
            throw new https_1.HttpsError('failed-precondition', 'This payment has already been reviewed.');
        }
        if (Number(payment.amountEtb) !== 300) {
            throw new https_1.HttpsError('failed-precondition', 'Subscription payment amount must equal 300 ETB.');
        }
        const studentId = assertValidDocId(payment.studentId, 'studentId');
        const deptId = assertValidDocId(payment.departmentId, 'departmentId');
        if (typeof payment.receiptFileName !== 'string' ||
            payment.receiptFileName.trim().length === 0 ||
            !isValidReceiptUrl(payment.receiptUrl, studentId)) {
            throw new https_1.HttpsError('failed-precondition', 'A valid uploaded payment receipt is required before approval.');
        }
        const studentRef = db.collection('students').doc(studentId);
        const deptRef = db.collection('departments').doc(deptId);
        const [studentSnap, deptSnap] = await Promise.all([tx.get(studentRef), tx.get(deptRef)]);
        if (!studentSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Target student profile does not exist.');
        }
        if (!deptSnap.exists || deptSnap.data().isActive === false) {
            throw new https_1.HttpsError('failed-precondition', 'Target payment department does not exist or is inactive.');
        }
        const studentData = studentSnap.data();
        if (studentData.subscriptionStatus === 'suspended') {
            throw new https_1.HttpsError('failed-precondition', 'Suspended student accounts cannot be activated via payment approval.');
        }
        if (studentData.departmentId !== deptId) {
            throw new https_1.HttpsError('failed-precondition', 'Payment department does not match student profile department; unauthorized department switch blocked.');
        }
        if (studentData.subscriptionStatus === 'active' &&
            studentData.subscribedDepartmentId === deptId) {
            throw new https_1.HttpsError('failed-precondition', 'Student subscription is already active for this department.');
        }
        const canonicalDeptName = String(deptSnap.data().name || payment.departmentName || deptId).slice(0, 120);
        tx.update(paymentRef, {
            status: 'approved',
            adminNote: safeNote,
            reviewedBy: reviewerEmail,
            reviewedByUid: reviewerUid,
            reviewedAt: firestore_1.FieldValue.serverTimestamp(),
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
        });
        tx.update(studentRef, {
            subscriptionStatus: 'active',
            departmentId: deptId,
            departmentName: canonicalDeptName,
            subscribedDepartmentId: deptId,
            subscribedDepartmentName: canonicalDeptName,
            subscriptionActivatedAt: firestore_1.FieldValue.serverTimestamp(),
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
        });
        const notifId = `ntf_pay_approved_${safePaymentId}`;
        tx.set(db.collection('notifications').doc(notifId), {
            id: notifId,
            recipientUid: studentId,
            title: 'Payment Approved — Subscription Active!',
            message: `Your 300 ETB payment (${String(payment.transactionReference || '')}) was verified by ${reviewerEmail}. Full access to ${canonicalDeptName} is now unlocked.`,
            type: 'subscription',
            read: false,
            createdAt: firestore_1.FieldValue.serverTimestamp(),
        });
        return {
            approved: true,
            paymentId: safePaymentId,
            studentId,
            departmentId: deptId,
            subscribedDepartmentId: deptId,
            departmentName: canonicalDeptName,
            status: 'approved',
        };
    });
});
/**
 * Atomic payment rejection & student notification.
 * Preserves existing active subscription if one is already valid.
 */
exports.rejectPayment = (0, https_1.onCall)(async (request) => {
    const { uid: reviewerUid, email: reviewerEmail } = await assertVerifiedEnabledAdmin(request.auth);
    const { paymentId, reason } = request.data;
    const safePaymentId = assertValidDocId(paymentId, 'paymentId');
    const safeReason = typeof reason === 'string' && reason.trim().length > 0
        ? reason.trim().slice(0, 500)
        : 'Transaction reference could not be verified.';
    return await db.runTransaction(async (tx) => {
        const paymentRef = db.collection('payments').doc(safePaymentId);
        const paymentSnap = await tx.get(paymentRef);
        if (!paymentSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Payment record not found.');
        }
        const payment = paymentSnap.data();
        if (payment.status !== 'pending') {
            throw new https_1.HttpsError('failed-precondition', 'This payment has already been processed.');
        }
        const studentId = assertValidDocId(payment.studentId, 'studentId');
        const studentRef = db.collection('students').doc(studentId);
        const studentSnap = await tx.get(studentRef);
        if (!studentSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Target student profile not found.');
        }
        const currentStatus = String(studentSnap.data().subscriptionStatus || 'none');
        tx.update(paymentRef, {
            status: 'rejected',
            adminNote: safeReason,
            reviewedBy: reviewerEmail,
            reviewedByUid: reviewerUid,
            reviewedAt: firestore_1.FieldValue.serverTimestamp(),
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
        });
        if (currentStatus !== 'active' && currentStatus !== 'suspended') {
            tx.update(studentRef, {
                subscriptionStatus: 'rejected',
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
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
            createdAt: firestore_1.FieldValue.serverTimestamp(),
        });
        return {
            rejected: true,
            paymentId: safePaymentId,
            studentId,
            status: 'rejected',
        };
    });
});
/**
 * Atomic department change request review by verified administrator.
 * Validates target department exists & is active. On approval, clears existing subscription so a
 * fresh 300 ETB payment verification is required for the new department. On rejection, preserves
 * the student's existing subscription unchanged.
 */
exports.reviewDepartmentChangeRequest = (0, https_1.onCall)(async (request) => {
    const { uid: reviewerUid, email: reviewerEmail } = await assertVerifiedEnabledAdmin(request.auth);
    const { requestId, decision, adminNote } = request.data;
    const safeReqId = assertValidDocId(requestId, 'requestId');
    if (decision !== 'approved' && decision !== 'rejected') {
        throw new https_1.HttpsError('invalid-argument', 'Decision must be approved or rejected.');
    }
    const safeNote = String(adminNote || '').trim().slice(0, 500) || `Request ${decision}.`;
    return await db.runTransaction(async (tx) => {
        const reqRef = db.collection('departmentChangeRequests').doc(safeReqId);
        const reqSnap = await tx.get(reqRef);
        if (!reqSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Department change request not found.');
        }
        const reqData = reqSnap.data();
        if (reqData.status !== 'pending') {
            throw new https_1.HttpsError('failed-precondition', 'Request has already been reviewed.');
        }
        const studentId = assertValidDocId(reqData.studentId, 'studentId');
        const targetDeptId = assertValidDocId(reqData.requestedDepartmentId, 'requestedDepartmentId');
        const studentRef = db.collection('students').doc(studentId);
        const deptRef = db.collection('departments').doc(targetDeptId);
        const [studentSnap, deptSnap] = await Promise.all([tx.get(studentRef), tx.get(deptRef)]);
        if (!studentSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Student profile not found.');
        }
        const studentData = studentSnap.data();
        let canonicalDeptName = String(reqData.requestedDepartmentName || targetDeptId).slice(0, 120);
        if (decision === 'approved') {
            if (!deptSnap.exists || deptSnap.data().isActive === false) {
                throw new https_1.HttpsError('failed-precondition', 'Requested department does not exist or is inactive.');
            }
            if (studentData.departmentId === targetDeptId) {
                throw new https_1.HttpsError('failed-precondition', 'Student is already in that department.');
            }
            canonicalDeptName = String(deptSnap.data().name || canonicalDeptName).slice(0, 120);
        }
        tx.update(reqRef, {
            status: decision,
            adminNote: safeNote,
            reviewedBy: reviewerEmail,
            reviewedByUid: reviewerUid,
            reviewedAt: firestore_1.FieldValue.serverTimestamp(),
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
        });
        if (decision === 'approved') {
            tx.update(studentRef, {
                departmentId: targetDeptId,
                departmentName: canonicalDeptName,
                subscriptionStatus: 'none',
                subscribedDepartmentId: null,
                subscribedDepartmentName: null,
                subscriptionActivatedAt: null,
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
            });
        }
        const notifId = `ntf_dcr_reviewed_${safeReqId}`;
        tx.set(db.collection('notifications').doc(notifId), {
            id: notifId,
            recipientUid: studentId,
            title: `Department Change Request ${decision === 'approved' ? 'Approved' : 'Rejected'}`,
            message: decision === 'approved'
                ? `Your department has been switched to ${canonicalDeptName}. Complete a 300 ETB subscription for your new department to unlock content.`
                : `Your request to switch to ${canonicalDeptName} was declined: ${safeNote}`,
            type: 'system',
            read: false,
            createdAt: firestore_1.FieldValue.serverTimestamp(),
        });
        return { updated: true, requestId: safeReqId, decision };
    });
});
/**
 * Allows verified administrators to suspend or lift suspension on a student account.
 * Unsuspending restores 'active' ONLY if an approved 300 ETB payment exists for their current
 * department; otherwise restores 'none' (prevents activating unpaid accounts).
 */
exports.setStudentAccountSuspension = (0, https_1.onCall)(async (request) => {
    await assertVerifiedEnabledAdmin(request.auth);
    const { studentId, action, reason } = request.data;
    const safeStudentId = assertValidDocId(studentId, 'studentId');
    if (action !== 'suspend' && action !== 'unsuspend') {
        throw new https_1.HttpsError('invalid-argument', 'Action must be suspend or unsuspend.');
    }
    return await db.runTransaction(async (tx) => {
        const studentRef = db.collection('students').doc(safeStudentId);
        const studentSnap = await tx.get(studentRef);
        if (!studentSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Student profile not found.');
        }
        const studentData = studentSnap.data();
        const currentDeptId = String(studentData.departmentId || '');
        let nextStatus = 'suspended';
        if (action === 'unsuspend') {
            const approvedSnap = await tx.get(db
                .collection('payments')
                .where('studentId', '==', safeStudentId)
                .where('departmentId', '==', currentDeptId)
                .where('status', '==', 'approved')
                .limit(1));
            nextStatus = !approvedSnap.empty && studentData.subscribedDepartmentId === currentDeptId
                ? 'active'
                : 'none';
        }
        tx.update(studentRef, {
            subscriptionStatus: nextStatus,
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
        });
        const notifId = `ntf_status_${safeStudentId}_${Date.now()}`;
        tx.set(db.collection('notifications').doc(notifId), {
            id: notifId,
            recipientUid: safeStudentId,
            title: action === 'suspend' ? 'Account Suspended' : 'Account Suspension Lifted',
            message: action === 'suspend'
                ? `Your account has been suspended by an administrator${reason ? `: ${String(reason).slice(0, 200)}` : '.'}`
                : `Your account suspension has been lifted. Current subscription status: ${nextStatus.toUpperCase()}.`,
            type: 'system',
            read: false,
            createdAt: firestore_1.FieldValue.serverTimestamp(),
        });
        return { updated: true, studentId: safeStudentId, subscriptionStatus: nextStatus };
    });
});
/**
 * Trusted server-side single-question verification for Practice Mode & Daily Question.
 * Prevents exposing paid question answer keys before the student selects an option.
 */
exports.checkPracticeAnswer = (0, https_1.onCall)(async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Sign in required.');
    }
    await assertEnabledUser(request.auth.uid);
    const { questionId, selectedOption } = request.data;
    const safeQuestionId = assertValidDocId(questionId, 'questionId');
    if (typeof selectedOption !== 'number' ||
        !Number.isInteger(selectedOption) ||
        selectedOption < 0 ||
        selectedOption > 4) {
        throw new https_1.HttpsError('invalid-argument', 'Valid selectedOption (0-4) is required.');
    }
    const qSnap = await db.collection('questions').doc(safeQuestionId).get();
    if (!qSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Question not found.');
    }
    const qData = qSnap.data();
    const optionCount = Array.isArray(qData.options) ? qData.options.length : 4;
    if (selectedOption >= optionCount) {
        throw new https_1.HttpsError('invalid-argument', 'Selected option is out of bounds.');
    }
    const isAdminCaller = isAuthorizedAdminToken(request.auth.token);
    if (!isAdminCaller && qData.isDemoSample !== true) {
        const studentSnap = await db.collection('students').doc(request.auth.uid).get();
        const student = studentSnap.data();
        if (!student ||
            student.subscriptionStatus !== 'active' ||
            student.subscribedDepartmentId !== qData.departmentId) {
            throw new https_1.HttpsError('permission-denied', 'Active subscription required for this department.');
        }
    }
    const keySnap = await db.collection('questionKeys').doc(safeQuestionId).get();
    if (!keySnap.exists && qData.isDemoSample !== true) {
        throw new https_1.HttpsError('failed-precondition', 'Question answer key is missing.');
    }
    const keyData = keySnap.exists ? keySnap.data() : qData;
    if (typeof keyData.correctIndex !== 'number' ||
        !Number.isInteger(keyData.correctIndex) ||
        keyData.correctIndex < 0 ||
        keyData.correctIndex >= optionCount) {
        throw new https_1.HttpsError('failed-precondition', 'Question answer key is invalid.');
    }
    const correctIndex = Number(keyData.correctIndex);
    return {
        questionId: safeQuestionId,
        isCorrect: selectedOption === correctIndex,
        correctIndex,
        explanation: String(keyData.explanation || ''),
        distractorRationales: Array.isArray(keyData.distractorRationales)
            ? keyData.distractorRationales.map((x) => String(x))
            : [],
        materialReference: typeof keyData.materialReference === 'string' ? keyData.materialReference : null,
    };
});
/**
 * Trusted server-side examination grading & authoritative leaderboard calculator.
 * Rejects duplicate questionIds, derives authoritative passThreshold from mock/department records,
 * grades answers against private /questionKeys inside a transaction, and updates /leaderboard/{uid}.
 */
exports.gradeExamSubmission = (0, https_1.onCall)(async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication required.');
    }
    const uid = request.auth.uid;
    await assertEnabledUser(uid);
    const { examTitle, subject, mode, mockExamId, timeSpentSeconds, questionIds, selectedAnswers, } = request.data;
    if (!Array.isArray(questionIds) ||
        !Array.isArray(selectedAnswers) ||
        questionIds.length === 0 ||
        questionIds.length > 200 ||
        questionIds.length !== selectedAnswers.length) {
        throw new https_1.HttpsError('invalid-argument', 'Valid questionIds and selectedAnswers arrays are required.');
    }
    const safeQuestionIds = questionIds.map((id) => assertValidDocId(id, 'questionId'));
    if (new Set(safeQuestionIds).size !== safeQuestionIds.length) {
        throw new https_1.HttpsError('invalid-argument', 'Duplicate question IDs are not permitted in an exam submission.');
    }
    const safeSelectedAnswers = selectedAnswers.map((ans) => {
        if (typeof ans !== 'number' || !Number.isInteger(ans) || ans < -1 || ans > 4) {
            throw new https_1.HttpsError('invalid-argument', 'Selected answers must be integers between -1 and 4.');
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
            throw new https_1.HttpsError('failed-precondition', 'Student profile not found.');
        }
        const student = studentSnap.data();
        if (student.subscriptionStatus !== 'active' || !student.subscribedDepartmentId) {
            throw new https_1.HttpsError('permission-denied', 'Active department subscription required.');
        }
        const deptId = String(student.subscribedDepartmentId);
        const deptName = String(student.subscribedDepartmentName || student.departmentName || deptId);
        const deptSnap = await tx.get(db.collection('departments').doc(deptId));
        const mockSnap = safeMockId
            ? await tx.get(db.collection('mockExams').doc(safeMockId))
            : null;
        let rawThreshold = deptSnap.exists ? deptSnap.data().passThreshold : 50;
        if (mockSnap && mockSnap.exists) {
            const mockData = mockSnap.data();
            if (mockData.departmentId !== deptId) {
                throw new https_1.HttpsError('permission-denied', 'Mock exam does not belong to your department.');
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
        const weakIdsToAdd = [];
        const reviewKeys = {};
        for (let i = 0; i < safeQuestionIds.length; i++) {
            const qId = safeQuestionIds[i];
            const qSnap = qSnaps[i];
            if (!qSnap.exists) {
                throw new https_1.HttpsError('not-found', `Question ${qId} not found.`);
            }
            const qData = qSnap.data();
            if (qData.departmentId !== deptId && qData.isDemoSample !== true) {
                throw new https_1.HttpsError('permission-denied', 'Cross-department question submission blocked.');
            }
            const optionCount = Array.isArray(qData.options) ? qData.options.length : 4;
            const kSnap = kSnaps[i];
            if (!kSnap.exists && qData.isDemoSample !== true) {
                throw new https_1.HttpsError('failed-precondition', `Answer key missing for question ${qId}.`);
            }
            const kData = kSnap.exists ? kSnap.data() : qData;
            if (typeof kData.correctIndex !== 'number' ||
                !Number.isInteger(kData.correctIndex) ||
                kData.correctIndex < 0 ||
                kData.correctIndex >= optionCount) {
                throw new https_1.HttpsError('failed-precondition', `Invalid answer key for question ${qId}.`);
            }
            const correctIndex = Number(kData.correctIndex);
            const picked = safeSelectedAnswers[i];
            reviewKeys[qId] = {
                correctIndex,
                explanation: String(kData.explanation || ''),
                distractorRationales: Array.isArray(kData.distractorRationales)
                    ? kData.distractorRationales.map((x) => String(x))
                    : [],
                materialReference: typeof kData.materialReference === 'string' ? kData.materialReference : null,
            };
            if (picked < 0 || picked >= optionCount) {
                unansweredCount++;
                weakIdsToAdd.push(qId);
            }
            else if (picked === correctIndex) {
                correctCount++;
            }
            else {
                incorrectCount++;
                weakIdsToAdd.push(qId);
            }
        }
        const totalQuestions = safeQuestionIds.length;
        const scorePercent = Number(((correctCount / totalQuestions) * 100).toFixed(1));
        const passed = scorePercent >= safeThreshold;
        const safeDuration = Math.min(36000, Math.max(0, Math.round(Number(timeSpentSeconds || 0))));
        const safeMode = mode === 'Practice Mode' || mode === 'Daily Question' ? mode : 'Timed Mock';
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
            createdAt: firestore_1.FieldValue.serverTimestamp(),
        };
        const allScores = prevAttemptsSnap.docs.map((d) => Number(d.data().scorePercent || 0));
        allScores.push(scorePercent);
        const bestScorePercent = Number(Math.max(...allScores).toFixed(1));
        const averageScorePercent = Number((allScores.reduce((acc, s) => acc + s, 0) / allScores.length).toFixed(1));
        const mergedWeak = Array.from(new Set([
            ...(Array.isArray(student.weakQuestionIds) ? student.weakQuestionIds : []),
            ...weakIdsToAdd,
        ])).slice(0, 200);
        const studentCode = String(student.studentCode || '0000');
        const firstName = String(student.fullName || 'Student').trim().split(/\s+/)[0] || 'Student';
        const optIn = Boolean(student.leaderboardOptIn);
        tx.set(db.collection('examAttempts').doc(attemptId), attemptPayload);
        tx.update(studentRef, {
            weakQuestionIds: mergedWeak,
            studyStreak: Number(student.studyStreak || 0) + 1,
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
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
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
        });
        const examNotifId = `ntf_exam_${attemptId}`;
        tx.set(db.collection('notifications').doc(examNotifId), {
            id: examNotifId,
            recipientUid: uid,
            title: `Exam Graded: ${cleanTitle}`,
            message: `Verified score: ${scorePercent}% (${correctCount}/${totalQuestions} correct) — ${passed ? 'PASSED' : 'NEEDS REVIEW'}.`,
            type: 'exam',
            read: false,
            createdAt: firestore_1.FieldValue.serverTimestamp(),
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
exports.recalculateLeaderboard = (0, https_1.onCall)(async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication required.');
    }
    await assertEnabledUser(request.auth.uid);
    const { targetUid } = (request.data || {});
    const uidToRecalc = targetUid && isAuthorizedAdminToken(request.auth.token)
        ? assertValidDocId(targetUid, 'targetUid')
        : request.auth.uid;
    await computeAndPersistLeaderboard(uidToRecalc);
    return { recalculated: true, uid: uidToRecalc };
});
/**
 * Automatic trusted notifications & leaderboard synchronization triggers.
 */
exports.onStudentCreated = (0, firestore_2.onDocumentCreated)('students/{uid}', async (event) => {
    const data = event.data?.data();
    if (!data)
        return;
    const uid = event.params.uid;
    const batch = db.batch();
    const welcomeId = `ntf_welcome_${uid}`;
    batch.set(db.collection('notifications').doc(welcomeId), {
        id: welcomeId,
        recipientUid: uid,
        title: 'Welcome to ETHIO EXIT PREP',
        message: `Account ${data.studentCode || ''} registered for ${data.departmentName || 'your department'}. Verify your email and submit the 300 ETB subscription to unlock full access.`,
        type: 'registration',
        read: false,
        createdAt: firestore_1.FieldValue.serverTimestamp(),
    }, { merge: true });
    const adminId = `ntf_admin_reg_${uid}`;
    batch.set(db.collection('notifications').doc(adminId), {
        id: adminId,
        recipientUid: 'ADMIN',
        title: `New Student Registered: ${data.fullName || 'Student'}`,
        message: `${data.fullName || ''} (${data.email || ''}) registered for ${data.departmentName || ''} at ${data.university || ''}.`,
        type: 'registration',
        read: false,
        createdAt: firestore_1.FieldValue.serverTimestamp(),
    }, { merge: true });
    await batch.commit();
});
exports.onStudentUpdated = (0, firestore_2.onDocumentUpdated)('students/{uid}', async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after)
        return;
    const leaderboardFieldsChanged = before.leaderboardOptIn !== after.leaderboardOptIn ||
        before.fullName !== after.fullName ||
        before.university !== after.university ||
        before.subscribedDepartmentId !== after.subscribedDepartmentId;
    if (leaderboardFieldsChanged) {
        await computeAndPersistLeaderboard(event.params.uid, after);
    }
});
exports.onPaymentCreated = (0, firestore_2.onDocumentCreated)('payments/{paymentId}', async (event) => {
    const data = event.data?.data();
    if (!data)
        return;
    const paymentId = event.params.paymentId;
    const batch = db.batch();
    const studentNotifId = `ntf_pay_st_${paymentId}`;
    batch.set(db.collection('notifications').doc(studentNotifId), {
        id: studentNotifId,
        recipientUid: data.studentId,
        title: 'Payment Submitted (Pending Verification)',
        message: `Your 300 ETB payment (${data.transactionReference || ''}) for ${data.departmentName || ''} is pending verification.`,
        type: 'payment',
        read: false,
        createdAt: firestore_1.FieldValue.serverTimestamp(),
    }, { merge: true });
    const adminNotifId = `ntf_pay_ad_${paymentId}`;
    batch.set(db.collection('notifications').doc(adminNotifId), {
        id: adminNotifId,
        recipientUid: 'ADMIN',
        title: `Payment Verification Needed: ${data.studentName || 'Student'}`,
        message: `300 ETB via ${data.paymentMethod || ''} (Ref: ${data.transactionReference || ''}) for ${data.departmentName || ''}.`,
        type: 'payment',
        read: false,
        createdAt: firestore_1.FieldValue.serverTimestamp(),
    }, { merge: true });
    await batch.commit();
});
exports.onDeptChangeRequestCreated = (0, firestore_2.onDocumentCreated)('departmentChangeRequests/{requestId}', async (event) => {
    const data = event.data?.data();
    if (!data)
        return;
    const notifId = `ntf_dcr_${event.params.requestId}`;
    await db
        .collection('notifications')
        .doc(notifId)
        .set({
        id: notifId,
        recipientUid: 'ADMIN',
        title: `Department Change Request: ${data.studentName || 'Student'}`,
        message: `Requested switch from ${data.currentDepartmentName || ''} to ${data.requestedDepartmentName || ''}.`,
        type: 'system',
        read: false,
        createdAt: firestore_1.FieldValue.serverTimestamp(),
    }, { merge: true });
});
exports.onSupportRequestCreated = (0, firestore_2.onDocumentCreated)('supportRequests/{requestId}', async (event) => {
    const data = event.data?.data();
    if (!data)
        return;
    const notifId = `ntf_sup_${event.params.requestId}`;
    await db
        .collection('notifications')
        .doc(notifId)
        .set({
        id: notifId,
        recipientUid: 'ADMIN',
        title: `New Support Ticket: ${String(data.subject || 'Inquiry').slice(0, 120)}`,
        message: `${data.name || 'Student'} (${data.email || ''}) submitted a support request.`,
        type: 'support',
        read: false,
        createdAt: firestore_1.FieldValue.serverTimestamp(),
    }, { merge: true });
});
exports.onSupportRequestUpdated = (0, firestore_2.onDocumentUpdated)('supportRequests/{requestId}', async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after || !after.studentId)
        return;
    if (before.adminReply !== after.adminReply && after.adminReply) {
        const notifId = `ntf_sup_res_${event.params.requestId}`;
        await db.collection('notifications').doc(notifId).set({
            id: notifId,
            recipientUid: after.studentId,
            title: `Support Reply: ${String(after.subject || 'Your Request').slice(0, 120)}`,
            message: String(after.adminReply).slice(0, 750),
            type: 'support',
            read: false,
            createdAt: firestore_1.FieldValue.serverTimestamp(),
        });
    }
});
//# sourceMappingURL=index.js.map