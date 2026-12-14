import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { initializeApp as initializeAdminApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { GoogleGenAI, Type } from '@google/genai';
import {
  dispatchEventEmails,
  getEmailServiceStatus,
} from './server/emailService.ts';
import type { EmailEventType, EmailContext } from './server/emailService.ts';
import { buildStudyMaterialPdf } from './server/pdfGenerator.ts';
import {
  AUTHORIZED_ADMIN_EMAILS,
  computeNextStatusAfterSuspensionToggle,
  detectReceiptFileSignature,
  isAuthorizedAdminClaims,
  isValidDocId,
  isValidEmailAddress,
  isValidPdfBuffer,
  isValidReceiptPathForStudent,
  mergeAdminCustomClaims,
  resolveAuthoritativePassThreshold,
  stripHeaderControlChars,
  validateAiGeneratedQuestions,
  validateExamSubmissionInputs,
} from './server/securityHelpers.ts';

const firebaseConfig = {
  projectId: process.env.FIREBASE_PROJECT_ID || 'ethio-exit-prep-21',
  firestoreDatabaseId: process.env.FIRESTORE_DATABASE_ID || '(default)',
};
const firestoreDatabaseId = firebaseConfig.firestoreDatabaseId;

const adminApp = getApps().length
  ? getApp()
  : initializeAdminApp({ projectId: firebaseConfig.projectId });
const adminDb = getFirestore(adminApp);

const UPLOADS_ROOT = path.resolve(process.cwd(), 'uploads');
const RECEIPTS_DIR = path.resolve(UPLOADS_ROOT, 'receipts');
const MATERIALS_DIR = path.resolve(UPLOADS_ROOT, 'materials');
fs.mkdirSync(RECEIPTS_DIR, { recursive: true });
fs.mkdirSync(MATERIALS_DIR, { recursive: true });

interface AuthenticatedRequest extends Request {
  user?: DecodedIdToken;
  idToken?: string;
}

// Bounded in-memory fallback rate limiter (used only if Firestore rate-limit persistence is unavailable)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

async function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
): Promise<boolean> {
  const now = Date.now();
  const bucketId = crypto.createHash('sha256').update(key).digest('hex').slice(0, 40);

  try {
    const ref = adminDb.collection('_rateLimits').doc(bucketId);
    return await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const data = snap.exists ? snap.data()! : null;
      const resetAt = typeof data?.resetAt === 'number' ? data.resetAt : 0;
      const count = typeof data?.count === 'number' ? data.count : 0;

      if (!data || now > resetAt) {
        tx.set(ref, { count: 1, resetAt: now + windowMs, updatedAt: now });
        return true;
      }
      if (count >= maxRequests) {
        return false;
      }
      tx.update(ref, { count: count + 1, updatedAt: now });
      return true;
    });
  } catch {
    // Fallback to in-memory sliding window when Admin IAM credentials are not present locally
    if (rateBuckets.size > 5000) {
      rateBuckets.clear();
    }
    const existing = rateBuckets.get(bucketId);
    if (!existing || now > existing.resetAt) {
      rateBuckets.set(bucketId, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (existing.count >= maxRequests) {
      return false;
    }
    existing.count += 1;
    return true;
  }
}

async function assertUserEnabledIfAvailable(uid: string): Promise<{ disabled: boolean; emailVerified?: boolean; email?: string; displayName?: string; customClaims?: Record<string, unknown> } | null> {
  try {
    const record = await getAdminAuth(adminApp).getUser(uid);
    if (record.disabled) {
      throw new Error('ACCOUNT_DISABLED');
    }
    return {
      disabled: record.disabled,
      emailVerified: record.emailVerified,
      email: record.email,
      displayName: record.displayName,
      customClaims: (record.customClaims || {}) as Record<string, unknown>,
    };
  } catch (err) {
    if (err instanceof Error && err.message === 'ACCOUNT_DISABLED') {
      throw err;
    }
    // Admin IAM credentials may be absent in local preview; caller ID token already verified
    return null;
  }
}

async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      res.status(401).json({ error: 'Invalid authentication token.' });
      return;
    }
    const decoded = await getAdminAuth(adminApp).verifyIdToken(token);
    await assertUserEnabledIfAvailable(decoded.uid);
    req.user = decoded;
    req.idToken = token;
    next();
  } catch (err) {
    if (err instanceof Error && err.message === 'ACCOUNT_DISABLED') {
      res.status(403).json({ error: 'This account has been disabled.' });
      return;
    }
    res.status(401).json({ error: 'Invalid or expired authentication session.' });
  }
}

function isPrimaryAdmin(user?: DecodedIdToken): boolean {
  return isAuthorizedAdminClaims(user as Record<string, unknown> | undefined);
}

// Reads a Firestore document via REST API using the caller's own Firebase ID token,
// so Firestore security rules enforce strict ownership and subscription access server-side.
async function fetchFirestoreDocAsCaller(
  collectionPath: string,
  docId: string,
  idToken: string,
): Promise<Record<string, unknown> | null> {
  const safeCollection = collectionPath.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeCollection || !isValidDocId(docId)) return null;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId,
  )}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/${safeCollection}/${docId}`;

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${idToken}` },
  });

  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`Firestore access denied (${response.status})`);
  }
  const json = (await response.json()) as { fields?: Record<string, any> };
  if (!json.fields) return null;

  const parseValue = (v: any): unknown => {
    if (!v || typeof v !== 'object') return null;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('booleanValue' in v) return Boolean(v.booleanValue);
    if ('timestampValue' in v) return v.timestampValue;
    if ('nullValue' in v) return null;
    if ('arrayValue' in v) {
      return Array.isArray(v.arrayValue.values) ? v.arrayValue.values.map(parseValue) : [];
    }
    if ('mapValue' in v && v.mapValue.fields) {
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v.mapValue.fields)) {
        out[k] = parseValue(val);
      }
      return out;
    }
    return null;
  };

  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(json.fields)) {
    result[key] = parseValue(val);
  }
  return result;
}

async function checkIsAdminCaller(user: DecodedIdToken, _idToken: string): Promise<boolean> {
  if (!isPrimaryAdmin(user)) return false;
  try {
    const record = await assertUserEnabledIfAvailable(user.uid);
    if (record && !record.emailVerified) return false;
    return true;
  } catch {
    return false;
  }
}

async function verifyDepartmentSubscription(
  user: DecodedIdToken,
  idToken: string,
  departmentId: string,
): Promise<{ authorized: boolean; isAdmin: boolean; studentName?: string; departmentName?: string }> {
  if (!isValidDocId(departmentId)) {
    return { authorized: false, isAdmin: false };
  }
  if (await checkIsAdminCaller(user, idToken)) {
    return { authorized: true, isAdmin: true, studentName: user.name || 'Administrator' };
  }
  try {
    const student = await fetchFirestoreDocAsCaller('students', user.uid, idToken);
    if (!student) return { authorized: false, isAdmin: false };
    const isActive =
      student.subscriptionStatus === 'active' &&
      student.subscribedDepartmentId === departmentId;
    return {
      authorized: isActive,
      isAdmin: false,
      studentName: typeof student.fullName === 'string' ? student.fullName : undefined,
      departmentName: typeof student.subscribedDepartmentName === 'string' ? student.subscribedDepartmentName : undefined,
    };
  } catch {
    return { authorized: false, isAdmin: false };
  }
}

function isAllowedCorsOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    const appUrl = process.env.APP_URL ? new URL(process.env.APP_URL) : null;
    if (appUrl && parsed.origin === appUrl.origin) return true;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1') return true;
    if (
      host.endsWith('.run.app') ||
      host.endsWith('.web.app') ||
      host.endsWith('.firebaseapp.com') ||
      host.endsWith('.aistudio.google.com')
    ) {
      return parsed.protocol === 'https:';
    }
    return false;
  } catch {
    return false;
  }
}

const receiptUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only PNG, JPG, WEBP, or PDF payment receipts are accepted.'));
    }
  },
});

const materialUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files are allowed for study material uploads.'));
    }
  },
});

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Baseline security headers (intentionally omits X-Frame-Options for AI Studio preview compatibility)
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Strict CORS enforcement on /api/*
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (typeof origin === 'string') {
      if (!isAllowedCorsOrigin(origin)) {
        res.status(403).json({ error: 'Cross-origin request blocked.' });
        return;
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'ethio-exit-prep' });
  });

  app.get('/api/auth/admin-status', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user || !req.idToken) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const admin = await checkIsAdminCaller(req.user, req.idToken);
    res.json({
      isAdmin: admin,
      emailVerified: req.user.email_verified === true,
      email: req.user.email || null,
    });
  });

  app.post('/api/admin/provision-self', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user || !req.idToken) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const admin = await checkIsAdminCaller(req.user, req.idToken);
    if (!admin) {
      res.status(403).json({
        error: 'Only verified authorized administrator accounts can receive admin privileges.',
      });
      return;
    }
    try {
      const authAdmin = getAdminAuth(adminApp);
      const userRecord = await authAdmin.getUser(req.user.uid);
      const email = (userRecord.email || '').trim().toLowerCase();
      if (userRecord.disabled || !userRecord.emailVerified || !AUTHORIZED_ADMIN_EMAILS.includes(email as any)) {
        res.status(403).json({ error: 'Verified, active authorized admin email required.' });
        return;
      }
      await authAdmin.setCustomUserClaims(
        userRecord.uid,
        mergeAdminCustomClaims(userRecord.customClaims as Record<string, unknown> | undefined),
      );
      await adminDb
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
      res.json({ provisioned: true, uid: userRecord.uid, email });
    } catch (err) {
      console.error('provision-self failed:', err instanceof Error ? err.message : 'error');
      res.status(503).json({
        error: 'Unable to provision administrator custom claims on this server.',
      });
    }
  });

  app.post('/api/admin/sync-claims', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user || !req.idToken) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const admin = await checkIsAdminCaller(req.user, req.idToken);
    if (!admin) {
      res.status(403).json({ error: 'Administrator access required.' });
      return;
    }
    try {
      const synced: string[] = [];
      const authAdmin = getAdminAuth(adminApp);
      for (const email of AUTHORIZED_ADMIN_EMAILS) {
        try {
          const userRecord = await authAdmin.getUserByEmail(email);
          if (userRecord.emailVerified && !userRecord.disabled) {
            await authAdmin.setCustomUserClaims(
              userRecord.uid,
              mergeAdminCustomClaims(userRecord.customClaims as Record<string, unknown> | undefined),
            );
            await adminDb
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
          // Account may not be registered yet
        }
      }
      res.json({ synced });
    } catch (err) {
      console.error('sync-claims failed:', err instanceof Error ? err.message : 'error');
      res.status(503).json({
        error: 'Unable to sync administrator claims on this server.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Transactional Administrator Payment Approval, Rejection, Dept Review & Suspension
  // ---------------------------------------------------------------------------
  app.post(
    '/api/admin/payments/:paymentId/approve',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      if (!req.user || !req.idToken) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const admin = await checkIsAdminCaller(req.user, req.idToken);
      if (!admin) {
        res.status(403).json({ error: 'Administrator privileges required.' });
        return;
      }
      const paymentId = String(req.params.paymentId || '');
      if (!isValidDocId(paymentId)) {
        res.status(400).json({ error: 'Invalid paymentId.' });
        return;
      }
      const adminNoteRaw = (req.body as { adminNote?: string } | undefined)?.adminNote;
      const safeNote =
        typeof adminNoteRaw === 'string' && adminNoteRaw.trim().length > 0
          ? adminNoteRaw.trim().slice(0, 500)
          : 'Verified and approved.';
      const reviewerEmail = String(req.user.email || '').trim().toLowerCase();
      const reviewerUid = req.user.uid;

      try {
        const result = await adminDb.runTransaction(async (tx) => {
          const paymentRef = adminDb.collection('payments').doc(paymentId);
          const paymentSnap = await tx.get(paymentRef);
          if (!paymentSnap.exists) {
            throw new Error('NOT_FOUND:Payment record not found.');
          }
          const payment = paymentSnap.data()!;
          if (payment.status !== 'pending') {
            throw new Error('CONFLICT:This payment has already been reviewed.');
          }
          if (Number(payment.amountEtb) !== 300) {
            throw new Error('INVALID:Subscription payment amount must equal 300 ETB.');
          }

          const studentId = String(payment.studentId || '');
          const deptId = String(payment.departmentId || '');
          if (!isValidDocId(studentId) || !isValidDocId(deptId)) {
            throw new Error('INVALID:Payment contains invalid student or department identifier.');
          }
          if (
            typeof payment.receiptFileName !== 'string' ||
            payment.receiptFileName.trim().length === 0 ||
            !isValidReceiptPathForStudent(payment.receiptUrl, studentId)
          ) {
            throw new Error('INVALID:A valid uploaded payment receipt is required before approval.');
          }

          const studentRef = adminDb.collection('students').doc(studentId);
          const deptRef = adminDb.collection('departments').doc(deptId);
          const [studentSnap, deptSnap] = await Promise.all([tx.get(studentRef), tx.get(deptRef)]);
          if (!studentSnap.exists) {
            throw new Error('NOT_FOUND:Target student profile not found.');
          }
          if (!deptSnap.exists || deptSnap.data()!.isActive === false) {
            throw new Error('INVALID:Target payment department does not exist or is inactive.');
          }
          const studentData = studentSnap.data()!;
          if (studentData.subscriptionStatus === 'suspended') {
            throw new Error('CONFLICT:Suspended student accounts cannot be activated.');
          }
          if (studentData.departmentId !== deptId) {
            throw new Error(
              'CONFLICT:Payment department does not match student profile department; unauthorized department change blocked.',
            );
          }
          if (
            studentData.subscriptionStatus === 'active' &&
            studentData.subscribedDepartmentId === deptId
          ) {
            throw new Error('CONFLICT:Student subscription is already active for this department.');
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

          const notifId = `ntf_pay_approved_${paymentId}`;
          tx.set(adminDb.collection('notifications').doc(notifId), {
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
            paymentId,
            studentId,
            departmentId: deptId,
            subscribedDepartmentId: deptId,
            departmentName: canonicalDeptName,
            status: 'approved',
          };
        });

        res.json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.startsWith('NOT_FOUND:')) {
          res.status(404).json({ error: msg.slice('NOT_FOUND:'.length) });
        } else if (msg.startsWith('CONFLICT:') || msg.startsWith('INVALID:')) {
          res.status(400).json({ error: msg.replace(/^[A-Z]+:/, '') });
        } else {
          console.error('approvePayment failed:', msg);
          res.status(503).json({ error: 'Payment approval service unavailable.' });
        }
      }
    },
  );

  app.post(
    '/api/admin/payments/:paymentId/reject',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      if (!req.user || !req.idToken) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const admin = await checkIsAdminCaller(req.user, req.idToken);
      if (!admin) {
        res.status(403).json({ error: 'Administrator privileges required.' });
        return;
      }
      const paymentId = String(req.params.paymentId || '');
      if (!isValidDocId(paymentId)) {
        res.status(400).json({ error: 'Invalid paymentId.' });
        return;
      }
      const reasonRaw = (req.body as { reason?: string } | undefined)?.reason;
      const safeReason =
        typeof reasonRaw === 'string' && reasonRaw.trim().length > 0
          ? reasonRaw.trim().slice(0, 500)
          : 'Transaction reference could not be verified.';
      const reviewerEmail = String(req.user.email || '').trim().toLowerCase();
      const reviewerUid = req.user.uid;

      try {
        const result = await adminDb.runTransaction(async (tx) => {
          const paymentRef = adminDb.collection('payments').doc(paymentId);
          const paymentSnap = await tx.get(paymentRef);
          if (!paymentSnap.exists) {
            throw new Error('NOT_FOUND:Payment record not found.');
          }
          const payment = paymentSnap.data()!;
          if (payment.status !== 'pending') {
            throw new Error('CONFLICT:This payment has already been processed.');
          }

          const studentId = String(payment.studentId || '');
          if (!isValidDocId(studentId)) {
            throw new Error('CONFLICT:Payment references invalid studentId.');
          }
          const studentRef = adminDb.collection('students').doc(studentId);
          const studentSnap = await tx.get(studentRef);
          if (!studentSnap.exists) {
            throw new Error('NOT_FOUND:Target student profile not found.');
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

          const notifId = `ntf_pay_rejected_${paymentId}`;
          tx.set(adminDb.collection('notifications').doc(notifId), {
            id: notifId,
            recipientUid: studentId,
            title: 'Payment Verification Rejected',
            message: `Your payment (${String(payment.transactionReference || '')}) was rejected: ${safeReason}. Please submit a valid 300 ETB transaction reference.`,
            type: 'payment',
            read: false,
            createdAt: FieldValue.serverTimestamp(),
          });

          return { rejected: true, paymentId, studentId, status: 'rejected' };
        });

        res.json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.startsWith('NOT_FOUND:')) {
          res.status(404).json({ error: msg.slice('NOT_FOUND:'.length) });
        } else if (msg.startsWith('CONFLICT:')) {
          res.status(400).json({ error: msg.slice('CONFLICT:'.length) });
        } else {
          console.error('rejectPayment failed:', msg);
          res.status(503).json({ error: 'Payment rejection service unavailable.' });
        }
      }
    },
  );

  app.post(
    '/api/admin/department-change-requests/:requestId/review',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      if (!req.user || !req.idToken) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const admin = await checkIsAdminCaller(req.user, req.idToken);
      if (!admin) {
        res.status(403).json({ error: 'Administrator privileges required.' });
        return;
      }
      const requestId = String(req.params.requestId || '');
      if (!isValidDocId(requestId)) {
        res.status(400).json({ error: 'Invalid requestId.' });
        return;
      }
      const { decision, adminNote } = req.body as {
        decision?: 'approved' | 'rejected';
        adminNote?: string;
      };
      if (decision !== 'approved' && decision !== 'rejected') {
        res.status(400).json({ error: 'Decision must be approved or rejected.' });
        return;
      }
      const safeNote = String(adminNote || '').trim().slice(0, 500) || `Request ${decision}.`;
      const reviewerEmail = String(req.user.email || '').trim().toLowerCase();
      const reviewerUid = req.user.uid;

      try {
        const result = await adminDb.runTransaction(async (tx) => {
          const reqRef = adminDb.collection('departmentChangeRequests').doc(requestId);
          const reqSnap = await tx.get(reqRef);
          if (!reqSnap.exists) {
            throw new Error('NOT_FOUND:Department change request not found.');
          }
          const reqData = reqSnap.data()!;
          if (reqData.status !== 'pending') {
            throw new Error('CONFLICT:Request has already been reviewed.');
          }
          const studentId = String(reqData.studentId || '');
          const targetDeptId = String(reqData.requestedDepartmentId || '');
          if (!isValidDocId(studentId) || !isValidDocId(targetDeptId)) {
            throw new Error('CONFLICT:Invalid student or department identifier.');
          }
          const studentRef = adminDb.collection('students').doc(studentId);
          const deptRef = adminDb.collection('departments').doc(targetDeptId);
          const [studentSnap, deptSnap] = await Promise.all([tx.get(studentRef), tx.get(deptRef)]);
          if (!studentSnap.exists) {
            throw new Error('NOT_FOUND:Student profile not found.');
          }
          const studentData = studentSnap.data()!;
          let canonicalDeptName = String(reqData.requestedDepartmentName || targetDeptId).slice(0, 120);
          if (decision === 'approved') {
            if (!deptSnap.exists || deptSnap.data()!.isActive === false) {
              throw new Error('CONFLICT:Requested department does not exist or is inactive.');
            }
            if (studentData.departmentId === targetDeptId) {
              throw new Error('CONFLICT:Student is already assigned to that department.');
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

          const notifId = `ntf_dcr_reviewed_${requestId}`;
          tx.set(adminDb.collection('notifications').doc(notifId), {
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

          return { updated: true, requestId, decision };
        });

        res.json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.startsWith('NOT_FOUND:')) {
          res.status(404).json({ error: msg.slice('NOT_FOUND:'.length) });
        } else if (msg.startsWith('CONFLICT:')) {
          res.status(400).json({ error: msg.slice('CONFLICT:'.length) });
        } else {
          console.error('reviewDeptChange failed:', msg);
          res.status(503).json({ error: 'Department review service unavailable.' });
        }
      }
    },
  );

  app.post(
    '/api/admin/students/:studentId/status',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      if (!req.user || !req.idToken) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const admin = await checkIsAdminCaller(req.user, req.idToken);
      if (!admin) {
        res.status(403).json({ error: 'Administrator privileges required.' });
        return;
      }
      const studentId = String(req.params.studentId || '');
      if (!isValidDocId(studentId)) {
        res.status(400).json({ error: 'Invalid studentId.' });
        return;
      }
      const { action, reason } = req.body as { action?: 'suspend' | 'unsuspend'; reason?: string };
      if (action !== 'suspend' && action !== 'unsuspend') {
        res.status(400).json({ error: 'Action must be suspend or unsuspend.' });
        return;
      }

      try {
        const result = await adminDb.runTransaction(async (tx) => {
          const studentRef = adminDb.collection('students').doc(studentId);
          const studentSnap = await tx.get(studentRef);
          if (!studentSnap.exists) {
            throw new Error('NOT_FOUND:Student profile not found.');
          }
          const studentData = studentSnap.data()!;
          const currentDeptId = String(studentData.departmentId || '');
          let hasApproved = false;
          if (action === 'unsuspend') {
            const approvedSnap = await tx.get(
              adminDb
                .collection('payments')
                .where('studentId', '==', studentId)
                .where('departmentId', '==', currentDeptId)
                .where('status', '==', 'approved')
                .limit(1),
            );
            hasApproved = !approvedSnap.empty && studentData.subscribedDepartmentId === currentDeptId;
          }

          const nextStatus = computeNextStatusAfterSuspensionToggle({
            action,
            hasApprovedPaymentForDepartment: hasApproved,
          });

          tx.update(studentRef, {
            subscriptionStatus: nextStatus,
            updatedAt: FieldValue.serverTimestamp(),
          });

          const notifId = `ntf_status_${studentId}_${Date.now()}`;
          tx.set(adminDb.collection('notifications').doc(notifId), {
            id: notifId,
            recipientUid: studentId,
            title: action === 'suspend' ? 'Account Suspended' : 'Account Suspension Lifted',
            message:
              action === 'suspend'
                ? `Your account has been suspended by an administrator${reason ? `: ${String(reason).slice(0, 200)}` : '.'}`
                : `Your account suspension has been lifted. Current subscription status: ${nextStatus.toUpperCase()}.`,
            type: 'system',
            read: false,
            createdAt: FieldValue.serverTimestamp(),
          });

          return { updated: true, studentId, subscriptionStatus: nextStatus };
        });

        res.json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.startsWith('NOT_FOUND:')) {
          res.status(404).json({ error: msg.slice('NOT_FOUND:'.length) });
        } else {
          console.error('setStudentStatus failed:', msg);
          res.status(503).json({ error: 'Student account status service unavailable.' });
        }
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Server-Side Exam Practice Verification & Authoritative Grading
  // ---------------------------------------------------------------------------
  app.post('/api/exams/check-answer', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user || !req.idToken) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const { questionId, selectedOption } = req.body as {
      questionId?: string;
      selectedOption?: number;
    };
    if (
      !isValidDocId(questionId) ||
      typeof selectedOption !== 'number' ||
      !Number.isInteger(selectedOption) ||
      selectedOption < 0 ||
      selectedOption > 4
    ) {
      res.status(400).json({ error: 'Valid questionId and selectedOption are required.' });
      return;
    }

    try {
      const qSnap = await adminDb.collection('questions').doc(questionId).get();
      if (!qSnap.exists) {
        res.status(404).json({ error: 'Question not found.' });
        return;
      }
      const qData = qSnap.data()!;
      const optionCount = Array.isArray(qData.options) ? qData.options.length : 4;
      if (selectedOption >= optionCount) {
        res.status(400).json({ error: 'Selected option is out of bounds.' });
        return;
      }

      const isAdminCaller = await checkIsAdminCaller(req.user, req.idToken);

      if (!isAdminCaller && qData.isDemoSample !== true) {
        const access = await verifyDepartmentSubscription(
          req.user,
          req.idToken,
          String(qData.departmentId || ''),
        );
        if (!access.authorized) {
          res.status(403).json({ error: 'Active department subscription required.' });
          return;
        }
      }

      const keySnap = await adminDb.collection('questionKeys').doc(questionId).get();
      if (!keySnap.exists && qData.isDemoSample !== true) {
        res.status(412).json({ error: 'Question answer key is missing.' });
        return;
      }
      const keyData = keySnap.exists ? keySnap.data()! : qData;
      if (
        typeof keyData.correctIndex !== 'number' ||
        !Number.isInteger(keyData.correctIndex) ||
        keyData.correctIndex < 0 ||
        keyData.correctIndex >= optionCount
      ) {
        res.status(500).json({ error: 'Question answer key is not configured.' });
        return;
      }
      const correctIndex = Number(keyData.correctIndex);

      res.json({
        questionId,
        isCorrect: selectedOption === correctIndex,
        correctIndex,
        explanation: String(keyData.explanation || ''),
        distractorRationales: Array.isArray(keyData.distractorRationales)
          ? keyData.distractorRationales.map((x: unknown) => String(x))
          : [],
        materialReference:
          typeof keyData.materialReference === 'string' ? keyData.materialReference : null,
      });
    } catch (err) {
      console.error('check-answer failed:', err instanceof Error ? err.message : 'error');
      res.status(503).json({ error: 'Practice verification service unavailable.' });
    }
  });

  app.post('/api/exams/grade', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user || !req.idToken) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const uid = req.user.uid;
    const {
      examTitle,
      subject,
      mode,
      mockExamId,
      timeSpentSeconds,
      questionIds,
      selectedAnswers,
    } = req.body as {
      examTitle?: string;
      subject?: string;
      mode?: 'Timed Mock' | 'Practice Mode' | 'Daily Question';
      mockExamId?: string;
      timeSpentSeconds?: number;
      questionIds?: string[];
      selectedAnswers?: number[];
    };

    const validation = validateExamSubmissionInputs(questionIds, selectedAnswers);
    if (validation.ok === false) {
      res.status(400).json({ error: validation.error });
      return;
    }
    const safeQuestionIds = validation.questionIds;
    const safeSelectedAnswers = validation.selectedAnswers;
    const safeMockId = mockExamId ? (isValidDocId(mockExamId) ? mockExamId : null) : null;
    if (mockExamId && !safeMockId) {
      res.status(400).json({ error: 'Invalid mockExamId.' });
      return;
    }

    try {
      const studentRef = adminDb.collection('students').doc(uid);
      const qRefs = safeQuestionIds.map((id) => adminDb.collection('questions').doc(id));
      const kRefs = safeQuestionIds.map((id) => adminDb.collection('questionKeys').doc(id));
      const [qSnaps, kSnaps] = await Promise.all([
        adminDb.getAll(...qRefs),
        adminDb.getAll(...kRefs),
      ]);

      const attemptId = `att_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;

      const txResult = await adminDb.runTransaction(async (tx) => {
        const studentSnap = await tx.get(studentRef);
        if (!studentSnap.exists) {
          throw new Error('BAD_REQUEST:Student profile not found.');
        }
        const student = studentSnap.data()!;
        if (student.subscriptionStatus !== 'active' || !student.subscribedDepartmentId) {
          throw new Error('FORBIDDEN:Active department subscription required.');
        }

        const deptId = String(student.subscribedDepartmentId);
        const deptName = String(student.subscribedDepartmentName || student.departmentName || deptId);

        const deptSnap = await tx.get(adminDb.collection('departments').doc(deptId));
        const mockSnap = safeMockId
          ? await tx.get(adminDb.collection('mockExams').doc(safeMockId))
          : null;

        let mockThresholdPercent: unknown;
        if (mockSnap && mockSnap.exists) {
          const mockData = mockSnap.data()!;
          if (mockData.departmentId !== deptId) {
            throw new Error('FORBIDDEN:Mock exam does not belong to your department.');
          }
          mockThresholdPercent = mockData.passThresholdPercent;
        }
        const safeThreshold = resolveAuthoritativePassThreshold({
          mockThresholdPercent,
          deptThresholdPercent: deptSnap.exists ? deptSnap.data()!.passThreshold : undefined,
        });

        const prevAttemptsSnap = await tx.get(
          adminDb
            .collection('examAttempts')
            .where('studentId', '==', uid)
            .where('departmentId', '==', deptId),
        );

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
            throw new Error(`NOT_FOUND:Question ${qId} not found.`);
          }
          const qData = qSnap.data()!;
          if (qData.departmentId !== deptId && qData.isDemoSample !== true) {
            throw new Error('FORBIDDEN:Cross-department question submission blocked.');
          }

          const optionCount = Array.isArray(qData.options) ? qData.options.length : 4;
          const kSnap = kSnaps[i];
          if (!kSnap.exists && qData.isDemoSample !== true) {
            throw new Error(`BAD_REQUEST:Answer key missing for question ${qId}.`);
          }
          const kData = kSnap.exists ? kSnap.data()! : qData;
          if (
            typeof kData.correctIndex !== 'number' ||
            !Number.isInteger(kData.correctIndex) ||
            kData.correctIndex < 0 ||
            kData.correctIndex >= optionCount
          ) {
            throw new Error(`BAD_REQUEST:Invalid answer key for question ${qId}.`);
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

        tx.set(adminDb.collection('examAttempts').doc(attemptId), attemptPayload);
        tx.update(studentRef, {
          weakQuestionIds: mergedWeak,
          studyStreak: Number(student.studyStreak || 0) + 1,
          updatedAt: FieldValue.serverTimestamp(),
        });
        tx.set(adminDb.collection('leaderboard').doc(uid), {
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
        tx.set(adminDb.collection('notifications').doc(examNotifId), {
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

      res.json(txResult);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.startsWith('BAD_REQUEST:')) {
        res.status(400).json({ error: msg.slice('BAD_REQUEST:'.length) });
      } else if (msg.startsWith('FORBIDDEN:')) {
        res.status(403).json({ error: msg.slice('FORBIDDEN:'.length) });
      } else if (msg.startsWith('NOT_FOUND:')) {
        res.status(404).json({ error: msg.slice('NOT_FOUND:'.length) });
      } else {
        console.error('gradeExam failed:', msg);
        res.status(503).json({ error: 'Exam grading service unavailable.' });
      }
    }
  });

  app.post('/api/leaderboard/sync', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    try {
      const uid = req.user.uid;
      const studentSnap = await adminDb.collection('students').doc(uid).get();
      if (!studentSnap.exists) {
        res.json({ recalculated: false });
        return;
      }
      const student = studentSnap.data()!;
      const deptId = String(student.subscribedDepartmentId || student.departmentId || '');
      const deptName = String(student.subscribedDepartmentName || student.departmentName || deptId);
      if (!deptId) {
        res.json({ recalculated: false });
        return;
      }
      const attemptsSnap = await adminDb
        .collection('examAttempts')
        .where('studentId', '==', uid)
        .where('departmentId', '==', deptId)
        .get();
      if (attemptsSnap.empty) {
        res.json({ recalculated: false });
        return;
      }
      const scores = attemptsSnap.docs.map((d) => Number(d.data().scorePercent || 0));
      const bestScorePercent = Number(Math.max(...scores).toFixed(1));
      const averageScorePercent = Number(
        (scores.reduce((acc, s) => acc + s, 0) / scores.length).toFixed(1),
      );
      const studentCode = String(student.studentCode || '0000');
      const firstName = String(student.fullName || 'Student').trim().split(/\s+/)[0] || 'Student';
      const optIn = Boolean(student.leaderboardOptIn);

      await adminDb.collection('leaderboard').doc(uid).set({
        uid,
        displayName: optIn
          ? `${firstName} (${studentCode.slice(-4)})`.slice(0, 80)
          : `Candidate-${studentCode.slice(-4)}`.slice(0, 80),
        university: String(student.university || '').slice(0, 120),
        departmentId: deptId,
        departmentName: deptName.slice(0, 120),
        bestScorePercent,
        averageScorePercent,
        examsCompleted: scores.length,
        optIn,
        updatedAt: FieldValue.serverTimestamp(),
      });
      res.json({ recalculated: true, uid });
    } catch (err) {
      console.error('leaderboard sync failed:', err instanceof Error ? err.message : 'error');
      res.status(503).json({ error: 'Unable to sync leaderboard.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Email Notification Routes (Server-Verified Contexts)
  // ---------------------------------------------------------------------------
  app.get('/api/email/status', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user || !req.idToken) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const admin = await checkIsAdminCaller(req.user, req.idToken);
    if (!admin) {
      res.status(403).json({ error: 'Administrator access required.' });
      return;
    }
    res.json(getEmailServiceStatus());
  });

  app.post('/api/email/test', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user || !req.idToken) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const admin = await checkIsAdminCaller(req.user, req.idToken);
    if (!admin) {
      res.status(403).json({ error: 'Administrator access required.' });
      return;
    }
    const result = await dispatchEventEmails('admin_test', {
      studentName: req.user.name || 'Administrator',
      studentEmail: req.user.email,
      status: 'Configured',
    });
    res.json(result);
  });

  app.post('/api/email/notify', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user || !req.idToken) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!(await checkRateLimit(`email:${req.user.uid}`, 20, 60 * 60 * 1000))) {
      res.status(429).json({ error: 'Rate limit exceeded for email notifications.' });
      return;
    }

    const { eventType, context } = req.body as {
      eventType?: EmailEventType;
      context?: EmailContext;
    };

    const allowedStudentEvents: EmailEventType[] = [
      'student_registered',
      'email_verified',
      'subscription_requested',
      'payment_submitted',
      'password_reset',
      'support_request',
      'department_change_request',
    ];
    const allowedAdminEvents: EmailEventType[] = [
      ...allowedStudentEvents,
      'payment_approved',
      'payment_rejected',
      'support_reply',
      'account_status_changed',
      'admin_test',
    ];

    const isAdmin = await checkIsAdminCaller(req.user, req.idToken);
    const validList = isAdmin ? allowedAdminEvents : allowedStudentEvents;

    if (!eventType || !validList.includes(eventType)) {
      res.status(403).json({ error: 'Unauthorized or invalid notification event.' });
      return;
    }

    const uid = req.user.uid;
    let verifiedContext: EmailContext = {
      studentEmail: req.user.email || undefined,
    };

    try {
      // Derive authoritative entity fields rather than trusting arbitrary student-supplied payloads
      const readEntity = async (col: string, id: string): Promise<Record<string, unknown> | null> => {
        try {
          const snap = await adminDb.collection(col).doc(id).get();
          return snap.exists ? (snap.data() as Record<string, unknown>) : null;
        } catch {
          return fetchFirestoreDocAsCaller(col, id, req.idToken!);
        }
      };

      if (eventType === 'student_registered' || eventType === 'email_verified') {
        const studentDoc = await readEntity('students', uid);
        if (!studentDoc) {
          res.status(404).json({ error: 'Student profile not found.' });
          return;
        }
        verifiedContext = {
          studentName: String(studentDoc.fullName || 'Student'),
          studentEmail: String(studentDoc.email || req.user.email || ''),
          studentCode: String(studentDoc.studentCode || ''),
          university: String(studentDoc.university || ''),
          departmentName: String(studentDoc.departmentName || ''),
          status: eventType === 'email_verified' ? 'Email Verified' : 'Registered',
        };
        if (eventType === 'student_registered') {
          await Promise.all([
            adminDb.collection('notifications').doc(`ntf_welcome_${uid}`).set(
              {
                id: `ntf_welcome_${uid}`,
                recipientUid: uid,
                title: 'Welcome to ETHIO EXIT PREP',
                message: `Account ${verifiedContext.studentCode} registered for ${verifiedContext.departmentName}. Verify your email and submit the 300 ETB subscription to unlock full materials and mock exams.`,
                type: 'registration',
                read: false,
                createdAt: FieldValue.serverTimestamp(),
              },
              { merge: true },
            ),
            adminDb.collection('notifications').doc(`ntf_admin_reg_${uid}`).set(
              {
                id: `ntf_admin_reg_${uid}`,
                recipientUid: 'ADMIN',
                title: `New Student Registered: ${verifiedContext.studentName}`,
                message: `${verifiedContext.studentName} (${verifiedContext.studentEmail}) registered for ${verifiedContext.departmentName}.`,
                type: 'registration',
                read: false,
                createdAt: FieldValue.serverTimestamp(),
              },
              { merge: true },
            ),
          ]).catch(() => undefined);
        }
      } else if (
        eventType === 'payment_submitted' ||
        eventType === 'subscription_requested' ||
        eventType === 'payment_approved' ||
        eventType === 'payment_rejected'
      ) {
        const payId = context?.paymentId;
        if (!isValidDocId(payId)) {
          res.status(400).json({ error: 'Valid paymentId is required for payment notifications.' });
          return;
        }
        const payDoc = await readEntity('payments', payId);
        if (!payDoc) {
          res.status(404).json({ error: 'Payment record not found.' });
          return;
        }
        if (!isAdmin && payDoc.studentId !== uid) {
          res.status(403).json({ error: 'Forbidden payment notification reference.' });
          return;
        }
        verifiedContext = {
          paymentId: payId,
          studentName: String(payDoc.studentName || 'Student'),
          studentEmail: String(payDoc.studentEmail || ''),
          studentCode: typeof payDoc.studentCode === 'string' ? payDoc.studentCode : undefined,
          departmentName: String(payDoc.departmentName || ''),
          paymentMethod: String(payDoc.paymentMethod || ''),
          transactionReference: String(payDoc.transactionReference || ''),
          amountEtb: 300,
          status: String(payDoc.status || 'pending').toUpperCase(),
          reason: typeof payDoc.adminNote === 'string' ? payDoc.adminNote : undefined,
        };
        if (eventType === 'payment_submitted' && payDoc.status === 'pending') {
          await Promise.all([
            adminDb.collection('notifications').doc(`ntf_pay_st_${payId}`).set(
              {
                id: `ntf_pay_st_${payId}`,
                recipientUid: String(payDoc.studentId),
                title: 'Payment Submitted (Pending Verification)',
                message: `Your 300 ETB payment (${verifiedContext.transactionReference}) for ${verifiedContext.departmentName} is pending verification.`,
                type: 'payment',
                read: false,
                createdAt: FieldValue.serverTimestamp(),
              },
              { merge: true },
            ),
            adminDb.collection('notifications').doc(`ntf_pay_ad_${payId}`).set(
              {
                id: `ntf_pay_ad_${payId}`,
                recipientUid: 'ADMIN',
                title: `Payment Verification Needed: ${verifiedContext.studentName}`,
                message: `300 ETB via ${verifiedContext.paymentMethod} (Ref: ${verifiedContext.transactionReference}) for ${verifiedContext.departmentName}.`,
                type: 'payment',
                read: false,
                createdAt: FieldValue.serverTimestamp(),
              },
              { merge: true },
            ),
          ]).catch(() => undefined);
        }
      } else if (eventType === 'department_change_request') {
        const reqId = context?.requestId;
        if (!isValidDocId(reqId)) {
          res.status(400).json({ error: 'Valid requestId is required.' });
          return;
        }
        const reqDoc = await readEntity('departmentChangeRequests', reqId);
        if (!reqDoc) {
          res.status(404).json({ error: 'Department change request not found.' });
          return;
        }
        if (!isAdmin && reqDoc.studentId !== uid) {
          res.status(403).json({ error: 'Forbidden department change notification.' });
          return;
        }
        verifiedContext = {
          requestId: reqId,
          studentName: String(reqDoc.studentName || 'Student'),
          studentEmail: String(reqDoc.studentEmail || ''),
          departmentName: String(reqDoc.currentDepartmentName || reqDoc.currentDepartmentId || ''),
          requestedDepartmentName: String(reqDoc.requestedDepartmentName || ''),
          reason: String(reqDoc.reason || ''),
        };
        await adminDb.collection('notifications').doc(`ntf_dcr_${reqId}`).set(
          {
            id: `ntf_dcr_${reqId}`,
            recipientUid: 'ADMIN',
            title: `Department Change Request: ${verifiedContext.studentName}`,
            message: `Requested switch from ${verifiedContext.departmentName} to ${verifiedContext.requestedDepartmentName}.`,
            type: 'system',
            read: false,
            createdAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        ).catch(() => undefined);
      } else if (eventType === 'support_reply' || eventType === 'account_status_changed') {
        if (!isAdmin) {
          res.status(403).json({ error: 'Administrator privileges required.' });
          return;
        }
        if (eventType === 'account_status_changed' && isValidDocId(context?.studentId)) {
          const studentDoc = await readEntity('students', context!.studentId!);
          if (!studentDoc) {
            res.status(404).json({ error: 'Student not found.' });
            return;
          }
          verifiedContext = {
            studentName: String(studentDoc.fullName || 'Student'),
            studentEmail: String(studentDoc.email || ''),
            departmentName: String(studentDoc.departmentName || ''),
            status: String(studentDoc.subscriptionStatus || 'updated').toUpperCase(),
            reason: stripHeaderControlChars(context?.reason, 300),
          };
        } else {
          verifiedContext = {
            studentName: stripHeaderControlChars(context?.studentName, 120),
            studentEmail: isValidEmailAddress(context?.studentEmail) ? context!.studentEmail : undefined,
            subject: stripHeaderControlChars(context?.subject, 160),
            message: String(context?.message || '').slice(0, 2000),
            departmentName: stripHeaderControlChars(context?.departmentName, 120),
          };
        }
      } else {
        // password_reset / support_request
        const studentDoc = await readEntity('students', uid);
        verifiedContext = {
          studentName: studentDoc ? String(studentDoc.fullName || 'Student') : stripHeaderControlChars(context?.studentName, 120),
          studentEmail: req.user.email || (studentDoc ? String(studentDoc.email || '') : undefined),
          departmentName: studentDoc ? String(studentDoc.departmentName || '') : undefined,
          subject: stripHeaderControlChars(context?.subject, 160),
          message: String(context?.message || '').slice(0, 2000),
        };
      }
    } catch {
      res.status(403).json({ error: 'Unable to verify notification target record.' });
      return;
    }

    const result = await dispatchEventEmails(eventType, verifiedContext);
    res.json(result);
  });

  app.post('/api/contact', async (req: Request, res: Response) => {
    const clientKey = `contact:${req.ip || 'unknown'}`;
    if (!(await checkRateLimit(clientKey, 5, 60 * 60 * 1000))) {
      res.status(429).json({ error: 'Too many contact submissions. Please try again later.' });
      return;
    }
    const { name, email, departmentName, subject, message } = req.body as Record<string, unknown>;
    const cleanName = stripHeaderControlChars(name, 120);
    const cleanEmail = stripHeaderControlChars(email, 160);
    const cleanSubject = stripHeaderControlChars(subject, 200);
    const cleanMessage = typeof message === 'string' ? message.trim().slice(0, 2000) : '';
    if (
      cleanName.length < 2 ||
      !isValidEmailAddress(cleanEmail) ||
      cleanSubject.length < 3 ||
      cleanMessage.length < 5
    ) {
      res.status(400).json({ error: 'Please provide a valid name, email address, subject, and message.' });
      return;
    }
    const result = await dispatchEventEmails('support_request', {
      studentName: cleanName,
      studentEmail: cleanEmail,
      departmentName: stripHeaderControlChars(departmentName, 120) || 'General Inquiry',
      subject: cleanSubject,
      message: cleanMessage,
      status: 'Open Support Inquiry',
    });
    res.json({ received: true, emailDelivery: result });
  });

  // ---------------------------------------------------------------------------
  // Secure File Uploads (Magic-Byte Verified) & Authorized File Access
  // ---------------------------------------------------------------------------
  app.post(
    '/api/uploads/receipt',
    requireAuth,
    receiptUpload.single('receipt'),
    (req: AuthenticatedRequest, res: Response) => {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No receipt file provided.' });
        return;
      }
      const detectedMime = detectReceiptFileSignature(req.file.buffer);
      if (!detectedMime || detectedMime !== req.file.mimetype) {
        res.status(400).json({ error: 'Invalid file signature. Upload a genuine PNG, JPG, WEBP, or PDF receipt.' });
        return;
      }
      const extMap: Record<string, string> = {
        'image/png': 'png',
        'image/jpeg': 'jpg',
        'image/webp': 'webp',
        'application/pdf': 'pdf',
      };
      const ext = extMap[detectedMime];
      const safeUid = req.user.uid.replace(/[^a-zA-Z0-9_-]/g, '');
      const filename = `${safeUid}_${crypto.randomUUID()}.${ext}`;
      const targetPath = path.resolve(RECEIPTS_DIR, filename);
      if (!targetPath.startsWith(RECEIPTS_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid upload path.' });
        return;
      }
      fs.writeFileSync(targetPath, req.file.buffer);
      res.json({
        fileName: stripHeaderControlChars(req.file.originalname, 160) || filename,
        receiptUrl: `/api/files/receipts/${filename}`,
      });
    },
  );

  app.post(
    '/api/uploads/material',
    requireAuth,
    materialUpload.single('file'),
    async (req: AuthenticatedRequest, res: Response) => {
      if (!req.user || !req.idToken) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const admin = await checkIsAdminCaller(req.user, req.idToken);
      if (!admin) {
        res.status(403).json({ error: 'Only administrators can upload study material PDFs.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No PDF file uploaded.' });
        return;
      }
      if (!isValidPdfBuffer(req.file.buffer)) {
        res.status(400).json({ error: 'Invalid PDF file signature.' });
        return;
      }
      const filename = `material_${crypto.randomUUID()}.pdf`;
      const targetPath = path.resolve(MATERIALS_DIR, filename);
      if (!targetPath.startsWith(MATERIALS_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid upload path.' });
        return;
      }
      fs.writeFileSync(targetPath, req.file.buffer);
      res.json({
        fileName: stripHeaderControlChars(req.file.originalname, 160) || filename,
        fileUrl: `/api/files/materials/${filename}`,
      });
    },
  );

  app.get('/api/files/receipts/:filename', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user || !req.idToken) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const filename = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9_.-]+$/.test(filename) || filename.includes('..')) {
      res.status(400).json({ error: 'Invalid filename.' });
      return;
    }
    const safeUid = req.user.uid.replace(/[^a-zA-Z0-9_-]/g, '');
    const isAdmin = await checkIsAdminCaller(req.user, req.idToken);
    if (!isAdmin && !filename.startsWith(`${safeUid}_`)) {
      res.status(403).json({ error: 'You are not authorized to access this receipt.' });
      return;
    }
    const resolved = path.resolve(RECEIPTS_DIR, filename);
    if (!resolved.startsWith(RECEIPTS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Receipt file not found.' });
      return;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(resolved);
  });

  app.get('/api/files/materials/:filename', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user || !req.idToken) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const filename = String(req.params.filename || '');
    const departmentId = String(req.query.departmentId || '');
    if (!/^[a-zA-Z0-9_.-]+$/.test(filename) || filename.includes('..') || !isValidDocId(departmentId)) {
      res.status(400).json({ error: 'Invalid file request.' });
      return;
    }
    const access = await verifyDepartmentSubscription(req.user, req.idToken, departmentId);
    if (!access.authorized) {
      res.status(403).json({ error: 'Active subscription for this department is required to download.' });
      return;
    }
    const resolved = path.resolve(MATERIALS_DIR, filename);
    if (!resolved.startsWith(MATERIALS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'PDF file not found.' });
      return;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(resolved);
  });

  // Authorized Study Material PDF Download (enforces Firestore rules via caller's ID token!)
  app.get('/api/materials/:materialId/download-pdf', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user || !req.idToken) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const materialId = String(req.params.materialId || '');
    if (!isValidDocId(materialId)) {
      res.status(400).json({ error: 'Invalid material ID.' });
      return;
    }
    try {
      const material = await fetchFirestoreDocAsCaller('studyMaterials', materialId, req.idToken);
      if (!material) {
        res.status(404).json({ error: 'Study material not found.' });
        return;
      }
      const departmentId = String(material.departmentId || '');
      const access = await verifyDepartmentSubscription(req.user, req.idToken, departmentId);
      if (!access.authorized) {
        res.status(403).json({ error: 'Active subscription required for this department.' });
        return;
      }

      const fileUrl = typeof material.fileUrl === 'string' ? material.fileUrl : '';
      if (fileUrl.startsWith('/api/files/materials/')) {
        const uploadedName = fileUrl.replace('/api/files/materials/', '');
        if (/^[a-zA-Z0-9_.-]+$/.test(uploadedName) && !uploadedName.includes('..')) {
          const uploadedPath = path.resolve(MATERIALS_DIR, uploadedName);
          if (uploadedPath.startsWith(MATERIALS_DIR + path.sep) && fs.existsSync(uploadedPath)) {
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Cache-Control', 'private, no-store');
            res.setHeader('Content-Disposition', `attachment; filename="${materialId}.pdf"`);
            res.sendFile(uploadedPath);
            return;
          }
        }
      }

      const pdfBuffer = buildStudyMaterialPdf({
        title: String(material.title || 'Study Material'),
        departmentName: String(material.departmentName || departmentId),
        subject: String(material.subject || 'Core Course'),
        category: String(material.category || 'Study Notes'),
        sourceType: String(material.sourceType || 'Original Practice Material'),
        description: String(material.description || ''),
        contentBody: String(material.contentBody || ''),
        keyConcepts: Array.isArray(material.keyConcepts)
          ? material.keyConcepts.map((c) => String(c))
          : [],
        studentName: access.studentName || req.user.email || undefined,
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Disposition', `attachment; filename="${materialId}.pdf"`);
      res.send(pdfBuffer);
    } catch {
      res.status(403).json({ error: 'Access denied to this study material.' });
    }
  });

  // ---------------------------------------------------------------------------
  // AI Study Assistant (Gemini — Strict Department Subscription Enforced)
  // ---------------------------------------------------------------------------
  app.post('/api/ai/study-assistant', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user || !req.idToken) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!(await checkRateLimit(`ai:${req.user.uid}`, 40, 60 * 60 * 1000))) {
      res.status(429).json({ error: 'Hourly AI study session limit reached. Please pause and review your notes.' });
      return;
    }

    const { mode, departmentId, departmentName, subject, prompt, materialContent, examStats } = req.body as {
      mode?: 'ask' | 'generate_questions' | 'summarize' | 'revision_plan';
      departmentId?: string;
      departmentName?: string;
      subject?: string;
      prompt?: string;
      materialContent?: string;
      examStats?: string;
    };

    const allowedModes = ['ask', 'generate_questions', 'summarize', 'revision_plan'];
    const cleanPrompt = typeof prompt === 'string' ? prompt.trim().slice(0, 2000) : '';
    const cleanSubject = typeof subject === 'string' ? subject.trim().slice(0, 140) : '';
    const cleanMaterial = typeof materialContent === 'string' ? materialContent.slice(0, 8000) : '';
    const cleanStats = typeof examStats === 'string' ? examStats.slice(0, 500) : '';

    if (!isValidDocId(departmentId) || !mode || !allowedModes.includes(mode) || !cleanPrompt) {
      res.status(400).json({ error: 'Valid study assistant parameters are required.' });
      return;
    }

    const access = await verifyDepartmentSubscription(req.user, req.idToken, departmentId);
    if (!access.authorized) {
      res.status(403).json({
        error: 'An active, approved subscription for this department is required to use the AI Study Assistant.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'AI Study Assistant is not configured on this server.',
      });
      return;
    }

    const deptLabel = access.departmentName || stripHeaderControlChars(departmentName, 120) || departmentId;

    try {
      if (mode === 'generate_questions') {
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Generate 3 rigorous Ethiopian University Exit Exam style multiple-choice practice questions for the "${deptLabel}" department, focusing on "${cleanSubject || 'Core Curriculum'}" and topic: "${cleanPrompt}".
Every question must have 4 options, 1 correctIndex (0-3), a thorough step-by-step explanation, distractorRationales (4 concise reasons explaining each option), and relatedConcepts.`,
          config: {
            systemInstruction: `You are an academic exam tutor for Ethiopian university undergraduate students preparing for the national exit examination in ${deptLabel}. Only cover topics within ${deptLabel}. Clearly produce original curriculum-aligned model questions (never claim they are official past MoE papers).`,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  questionText: { type: Type.STRING },
                  options: { type: Type.ARRAY, items: { type: Type.STRING } },
                  correctIndex: { type: Type.INTEGER },
                  explanation: { type: Type.STRING },
                  distractorRationales: { type: Type.ARRAY, items: { type: Type.STRING } },
                  relatedConcepts: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['questionText', 'options', 'correctIndex', 'explanation', 'distractorRationales', 'relatedConcepts'],
              },
            },
          },
        });

        const rawParsed = JSON.parse((response.text ?? '[]').trim());
        const validatedQuestions = validateAiGeneratedQuestions(rawParsed);
        res.json({
          mode,
          sourceLabel: 'AI-Generated Model Questions (Practice Only)',
          questions: validatedQuestions,
        });
        return;
      }

      const systemInstruction = `You are the ETHIO EXIT PREP Academic Study Assistant exclusively for the ${deptLabel} department.
Rules:
1. Keep all explanations strictly aligned with Ethiopian undergraduate exit exam standards for ${deptLabel}.
2. If the student asks about a completely unrelated department (e.g., asking Medicine questions while subscribed to Economics), politely remind them that their active subscription covers ${deptLabel} and steer back to ${deptLabel}.
3. Provide clear, step-by-step academic explanations, formulas or frameworks where relevant, and practical exam-taking tips.`;

      let fullPrompt = cleanPrompt;
      if (mode === 'summarize') {
        fullPrompt = `Summarize the following ${deptLabel} study material into clear key takeaways, important definitions, and likely exit exam focus areas:\n\nTopic/Title: ${cleanPrompt}\n\nContent:\n${cleanMaterial}`;
      } else if (mode === 'revision_plan') {
        fullPrompt = `Create a structured, realistic revision plan for an Ethiopian university student in ${deptLabel}.
Student goal/timeline: ${cleanPrompt}
Recent exam performance context: ${cleanStats || 'Preparing for upcoming exit exam.'}
Include weekly milestones, priority subjects, and daily MCQ practice targets.`;
      } else if (cleanSubject) {
        fullPrompt = `Department: ${deptLabel}\nSubject: ${cleanSubject}\nStudent Question: ${cleanPrompt}`;
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: fullPrompt,
        config: { systemInstruction },
      });

      res.json({
        mode,
        department: deptLabel,
        reply: response.text || 'Unable to generate a response at this time.',
      });
    } catch (err) {
      console.error('AI Study Assistant failed:', err instanceof Error ? err.message : 'error');
      res.status(500).json({ error: 'Unable to process AI Study Assistant request right now.' });
    }
  });

  // Multer error handler
  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof multer.MulterError || err?.message?.includes('Only ')) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  });

  // Vite Dev Middleware OR Production Static Serving
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ETHIO EXIT PREP server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
