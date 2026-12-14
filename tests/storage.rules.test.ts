import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteObject, getBytes, listAll, ref, uploadBytes } from 'firebase/storage';
import { doc, setDoc, Timestamp, type Firestore } from 'firebase/firestore';

const PROJECT_ID = 'ethio-exit-prep-21';
const FIRESTORE_RULES_PATH = resolve(process.cwd(), 'firestore.rules');
const STORAGE_RULES_PATH = resolve(process.cwd(), 'storage.rules');

let testEnv: RulesTestEnvironment;

function studentStorage(uid: string, email = `${uid}@student.edu.et`) {
  return testEnv
    .authenticatedContext(uid, { email, email_verified: true })
    .storage();
}

function adminStorage(email = 'serekebirhan19@gmail.com', emailVerified = true) {
  return testEnv
    .authenticatedContext('admin_user', { email, email_verified: emailVerified })
    .storage();
}

async function seedStorageAndProfiles() {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore;
    const now = Timestamp.now();

    await setDoc(doc(db, 'students', 'student_unpaid'), {
      uid: 'student_unpaid',
      studentCode: 'EEP-2026-100001',
      fullName: 'Abebe Unpaid',
      email: 'unpaid@student.edu.et',
      phone: '+251911111111',
      university: 'Addis Ababa University',
      college: 'College of Business and Economics',
      departmentId: 'economics',
      departmentName: 'Economics',
      graduationYear: 2026,
      subscriptionStatus: 'none',
      subscribedDepartmentId: null,
      subscribedDepartmentName: null,
      studyStreak: 1,
      dailyGoalQuestions: 20,
      bookmarkedQuestionIds: [],
      weakQuestionIds: [],
      leaderboardOptIn: false,
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'students', 'student_econ_active'), {
      uid: 'student_econ_active',
      studentCode: 'EEP-2026-100002',
      fullName: 'Kebede Economics',
      email: 'econ@student.edu.et',
      phone: '+251922222222',
      university: 'Hawassa University',
      college: 'College of Business and Economics',
      departmentId: 'economics',
      departmentName: 'Economics',
      graduationYear: 2026,
      subscriptionStatus: 'active',
      subscribedDepartmentId: 'economics',
      subscribedDepartmentName: 'Economics',
      studyStreak: 5,
      dailyGoalQuestions: 25,
      bookmarkedQuestionIds: [],
      weakQuestionIds: [],
      leaderboardOptIn: true,
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'students', 'student_suspended'), {
      uid: 'student_suspended',
      studentCode: 'EEP-2026-100004',
      fullName: 'Suspended Student',
      email: 'suspended@student.edu.et',
      phone: '+251944444444',
      university: 'Addis Ababa University',
      college: 'College of Business and Economics',
      departmentId: 'economics',
      departmentName: 'Economics',
      graduationYear: 2026,
      subscriptionStatus: 'suspended',
      subscribedDepartmentId: null,
      subscribedDepartmentName: null,
      studyStreak: 0,
      dailyGoalQuestions: 20,
      bookmarkedQuestionIds: [],
      weakQuestionIds: [],
      leaderboardOptIn: false,
      createdAt: now,
      updatedAt: now,
    });

    const storage = ctx.storage();
    const samplePdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');
    const samplePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    await uploadBytes(ref(storage, 'materials/economics/notes.pdf'), samplePdf, {
      contentType: 'application/pdf',
    });
    await uploadBytes(ref(storage, 'materials/medicine/clinical.pdf'), samplePdf, {
      contentType: 'application/pdf',
    });
    await uploadBytes(ref(storage, 'receipts/student_econ_active/receipt.png'), samplePng, {
      contentType: 'image/png',
    });
  });
}

describe('ETHIO EXIT PREP Storage Security Rules', () => {
  before(async () => {
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: { rules: readFileSync(FIRESTORE_RULES_PATH, 'utf8') },
      storage: { rules: readFileSync(STORAGE_RULES_PATH, 'utf8') },
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.clearStorage();
    await seedStorageAndProfiles();
  });

  after(async () => {
    await testEnv.cleanup();
  });

  it('isolates /materials PDFs by active subscribed department and denies listing to students', async () => {
    const anon = testEnv.unauthenticatedContext().storage();
    const unpaid = studentStorage('student_unpaid');
    const econActive = studentStorage('student_econ_active');
    const admin2 = adminStorage('EsayasHailu1221@GMAIL.COM', true);

    await assertFails(getBytes(ref(anon, 'materials/economics/notes.pdf')));
    await assertFails(getBytes(ref(unpaid, 'materials/economics/notes.pdf')));

    // Active economics subscriber can download economics PDF, blocked from medicine PDF and listing
    await assertSucceeds(getBytes(ref(econActive, 'materials/economics/notes.pdf')));
    await assertFails(getBytes(ref(econActive, 'materials/medicine/clinical.pdf')));
    await assertFails(listAll(ref(econActive, 'materials/economics')));

    // Students cannot upload materials
    const fakePdf = Buffer.from('%PDF-1.4\n');
    await assertFails(
      uploadBytes(ref(econActive, 'materials/economics/malicious.pdf'), fakePdf, {
        contentType: 'application/pdf',
      }),
    );

    // Verified admin can list and upload valid PDFs (and cannot upload non-PDFs)
    await assertSucceeds(listAll(ref(admin2, 'materials/economics')));
    await assertSucceeds(
      uploadBytes(ref(admin2, 'materials/economics/official_2026.pdf'), fakePdf, {
        contentType: 'application/pdf',
      }),
    );
    await assertFails(
      uploadBytes(ref(admin2, 'materials/economics/script.html'), Buffer.from('<html>'), {
        contentType: 'text/html',
      }),
    );
  });

  it('enforces receipt ownership, size/type limits, suspended blocks, and audit preservation', async () => {
    const econActive = studentStorage('student_econ_active');
    const unpaid = studentStorage('student_unpaid');
    const suspended = studentStorage('student_suspended');
    const admin1 = adminStorage('serekebirhan19@gmail.com', true);
    const unverifiedAdmin = adminStorage('serekebirhan19@gmail.com', false);

    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01]);

    // Owner and verified admin can get receipt; other students & unverified admin cannot
    await assertSucceeds(getBytes(ref(econActive, 'receipts/student_econ_active/receipt.png')));
    await assertSucceeds(getBytes(ref(admin1, 'receipts/student_econ_active/receipt.png')));
    await assertFails(getBytes(ref(unpaid, 'receipts/student_econ_active/receipt.png')));
    await assertFails(getBytes(ref(unverifiedAdmin, 'receipts/student_econ_active/receipt.png')));

    // Student cannot delete receipts (audit preservation) or list others' receipts
    await assertFails(deleteObject(ref(econActive, 'receipts/student_econ_active/receipt.png')));
    await assertFails(listAll(ref(unpaid, 'receipts/student_econ_active')));

    // Valid receipt upload for own UID succeeds; cross-UID, bad MIME, empty, and suspended fail
    await assertSucceeds(
      uploadBytes(ref(unpaid, 'receipts/student_unpaid/new_receipt.png'), pngBytes, {
        contentType: 'image/png',
      }),
    );
    await assertFails(
      uploadBytes(ref(unpaid, 'receipts/student_econ_active/hijack.png'), pngBytes, {
        contentType: 'image/png',
      }),
    );
    await assertFails(
      uploadBytes(ref(unpaid, 'receipts/student_unpaid/payload.html'), Buffer.from('<script>'), {
        contentType: 'text/html',
      }),
    );
    await assertFails(
      uploadBytes(ref(unpaid, 'receipts/student_unpaid/empty.png'), Buffer.alloc(0), {
        contentType: 'image/png',
      }),
    );
    await assertFails(
      uploadBytes(ref(suspended, 'receipts/student_suspended/blocked.png'), pngBytes, {
        contentType: 'image/png',
      }),
    );
  });
});
