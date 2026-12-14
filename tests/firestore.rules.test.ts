import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';

const PROJECT_ID = 'ethio-exit-prep-21';
const RULES_PATH = resolve(process.cwd(), 'firestore.rules');

let testEnv: RulesTestEnvironment;

function asDb(ctx: ReturnType<RulesTestEnvironment['unauthenticatedContext']>): Firestore {
  return ctx.firestore() as unknown as Firestore;
}

function unauthDb(): Firestore {
  return asDb(testEnv.unauthenticatedContext());
}

function studentDb(
  uid: string,
  email = `${uid}@student.edu.et`,
  emailVerified = true,
  extraClaims: Record<string, unknown> = {},
): Firestore {
  return asDb(
    testEnv.authenticatedContext(uid, {
      email,
      email_verified: emailVerified,
      ...extraClaims,
    }),
  );
}

function adminDb(
  uid = 'admin_1',
  email = 'serekebirhan19@gmail.com',
  emailVerified = true,
  extraClaims: Record<string, unknown> = {},
): Firestore {
  return asDb(
    testEnv.authenticatedContext(uid, {
      email,
      email_verified: emailVerified,
      ...extraClaims,
    }),
  );
}

async function seedFixtureData() {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = asDb(ctx);
    const now = Timestamp.now();

    // Departments (required for announcement departmentId existence checks)
    await setDoc(doc(db, 'departments', 'economics'), {
      id: 'economics',
      name: 'Economics',
      faculty: 'Business & Economics',
      code: 'ECON',
      description: 'Microeconomics, Macroeconomics, Econometrics, and Development Economics.',
      coreCourses: ['Microeconomics', 'Macroeconomics', 'Econometrics'],
      passThreshold: 50,
      examDurationMinutes: 120,
      isActive: true,
      updatedAt: now,
    });

    await setDoc(doc(db, 'departments', 'medicine'), {
      id: 'medicine',
      name: 'Medicine',
      faculty: 'Health & Medical Sciences',
      code: 'MED',
      description: 'Internal Medicine, Surgery, Pediatrics, OBGYN, and Public Health.',
      coreCourses: ['Internal Medicine', 'Surgery', 'Pediatrics'],
      passThreshold: 60,
      examDurationMinutes: 150,
      isActive: true,
      updatedAt: now,
    });

    // Payment configuration
    await setDoc(doc(db, 'config', 'payment'), {
      accountHolder: 'Sereke Birhan',
      bankName: 'Commercial Bank of Ethiopia',
      bankAccountNumber: '1000123456789',
      telebirrNumber: '0911223344',
      subscriptionFeeEtb: 300,
      adminEmail: 'esayashailu1221@gmail.com',
      updatedAt: now,
    });

    // Students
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

    await setDoc(doc(db, 'students', 'student_med_active'), {
      uid: 'student_med_active',
      studentCode: 'EEP-2026-100003',
      fullName: 'Sara Medicine',
      email: 'med@student.edu.et',
      phone: '+251933333333',
      university: 'Jimma University',
      college: 'College of Health and Medical Sciences',
      departmentId: 'medicine',
      departmentName: 'Medicine',
      graduationYear: 2026,
      subscriptionStatus: 'active',
      subscribedDepartmentId: 'medicine',
      subscribedDepartmentName: 'Medicine',
      studyStreak: 4,
      dailyGoalQuestions: 30,
      bookmarkedQuestionIds: [],
      weakQuestionIds: [],
      leaderboardOptIn: true,
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'students', 'student_suspended'), {
      uid: 'student_suspended',
      studentCode: 'EEP-2026-100004',
      fullName: 'Suspended User',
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

    // Server-provisioned admin records
    await setDoc(doc(db, 'admins', 'admin_1'), {
      uid: 'admin_1',
      email: 'serekebirhan19@gmail.com',
      fullName: 'Sereke Birhan',
      role: 'super_admin',
      createdAt: now,
    });

    // Study materials
    await setDoc(doc(db, 'studyMaterials', 'mat_econ_1'), {
      id: 'mat_econ_1',
      departmentId: 'economics',
      departmentName: 'Economics',
      subject: 'Macroeconomics',
      category: 'Course Review',
      sourceType: 'University Material',
      title: 'IS-LM & Monetary Policy Summary',
      description: 'Core macroeconomic equilibrium framework.',
      contentBody: 'Detailed IS-LM equilibrium lecture notes for Ethiopian exit exam candidates.',
      keyConcepts: ['IS Curve', 'LM Curve'],
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'studyMaterials', 'mat_med_1'), {
      id: 'mat_med_1',
      departmentId: 'medicine',
      departmentName: 'Medicine',
      subject: 'Internal Medicine',
      category: 'Course Review',
      sourceType: 'University Material',
      title: 'Cardiology Exit Exam Notes',
      description: 'Clinical internal medicine notes.',
      contentBody: 'Comprehensive cardiovascular diagnostic algorithms and pharmacology.',
      keyConcepts: ['ECG', 'Heart Failure'],
      createdAt: now,
      updatedAt: now,
    });

    // Questions: 1 public demo + 2 paid (keys isolated in /questionKeys)
    await setDoc(doc(db, 'questions', 'q_demo_1'), {
      id: 'q_demo_1',
      departmentId: 'economics',
      departmentName: 'Economics',
      subject: 'Microeconomics',
      difficulty: 'Foundation',
      sourceType: 'Original Practice Material',
      questionText: 'What happens to demand when price increases, ceteris paribus?',
      options: [
        'Quantity demanded decreases',
        'Quantity demanded increases',
        'Supply shifts left',
        'None',
      ],
      correctIndex: 0,
      explanation: 'By the law of demand, price and quantity demanded move inversely.',
      distractorRationales: ['Correct', 'Opposite', 'Confuses supply', 'Incorrect'],
      relatedConcepts: ['Law of Demand'],
      isDemoSample: true,
      createdAt: now,
    });

    await setDoc(doc(db, 'questions', 'q_econ_paid_1'), {
      id: 'q_econ_paid_1',
      departmentId: 'economics',
      departmentName: 'Economics',
      subject: 'Econometrics',
      difficulty: 'Exit Exam Standard',
      sourceType: 'Original Practice Material',
      questionText: 'Which assumption ensures OLS estimators are unbiased under Gauss-Markov?',
      options: [
        'Zero conditional mean',
        'Unit root',
        'Perfect collinearity',
        'Serial correlation',
      ],
      relatedConcepts: ['Gauss-Markov Theorem'],
      isDemoSample: false,
      createdAt: now,
    });

    await setDoc(doc(db, 'questionKeys', 'q_econ_paid_1'), {
      id: 'q_econ_paid_1',
      departmentId: 'economics',
      correctIndex: 0,
      explanation: 'E(u|X) = 0 guarantees unbiasedness of OLS coefficient estimates.',
      distractorRationales: [
        'Correct',
        'Non-stationary',
        'Violates full rank',
        'Affects efficiency',
      ],
      createdAt: now,
    });

    await setDoc(doc(db, 'questions', 'q_med_paid_1'), {
      id: 'q_med_paid_1',
      departmentId: 'medicine',
      departmentName: 'Medicine',
      subject: 'Pathology',
      difficulty: 'Exit Exam Standard',
      sourceType: 'Original Practice Material',
      questionText: 'Which cellular change characterizes reversible cell injury?',
      options: ['Cellular swelling', 'Karyorrhexis', 'Karyolysis', 'Pyknosis'],
      relatedConcepts: ['Cell Injury'],
      isDemoSample: false,
      createdAt: now,
    });

    await setDoc(doc(db, 'questionKeys', 'q_med_paid_1'), {
      id: 'q_med_paid_1',
      departmentId: 'medicine',
      correctIndex: 0,
      explanation: 'Hydropic cellular swelling is the hallmark of reversible hypoxic injury.',
      distractorRationales: ['Correct', 'Irreversible', 'Irreversible', 'Irreversible'],
      createdAt: now,
    });

    // Mock exams
    await setDoc(doc(db, 'mockExams', 'mock_econ_1'), {
      id: 'mock_econ_1',
      departmentId: 'economics',
      departmentName: 'Economics',
      title: 'Economics Mock 1',
      subject: 'All Core Courses',
      difficulty: 'Mixed',
      questionCount: 20,
      durationMinutes: 45,
      passThresholdPercent: 50,
      isWeeklyMock: true,
      createdAt: now,
    });

    await setDoc(doc(db, 'mockExams', 'mock_med_1'), {
      id: 'mock_med_1',
      departmentId: 'medicine',
      departmentName: 'Medicine',
      title: 'Medicine Mock 1',
      subject: 'All Core Courses',
      difficulty: 'Mixed',
      questionCount: 20,
      durationMinutes: 45,
      passThresholdPercent: 50,
      isWeeklyMock: true,
      createdAt: now,
    });

    // Existing payment ref for duplicate detection
    await setDoc(doc(db, 'payments', 'pay_existing'), {
      id: 'pay_existing',
      studentId: 'student_econ_active',
      studentName: 'Kebede Economics',
      studentEmail: 'econ@student.edu.et',
      departmentId: 'economics',
      departmentName: 'Economics',
      amountEtb: 300,
      paymentMethod: 'Telebirr',
      transactionReference: 'TX_USED_999',
      refKey: 'TX_USED_999',
      payerName: 'Kebede',
      receiptFileName: 'existing_receipt.png',
      receiptUrl: 'storage:receipts/student_econ_active/existing_receipt.png',
      status: 'pending',
      adminNote: null,
      reviewedBy: null,
      reviewedByUid: null,
      reviewedAt: null,
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'paymentRefs', 'TX_USED_999'), {
      refKey: 'TX_USED_999',
      paymentId: 'pay_existing',
      studentId: 'student_econ_active',
      createdAt: now,
    });

    // Exam attempts & leaderboard
    await setDoc(doc(db, 'examAttempts', 'att_econ_1'), {
      id: 'att_econ_1',
      studentId: 'student_econ_active',
      studentName: 'Kebede Economics',
      departmentId: 'economics',
      departmentName: 'Economics',
      examTitle: 'Economics Mock 1',
      subject: 'Macroeconomics',
      mode: 'Timed Mock',
      totalQuestions: 10,
      correctCount: 8,
      incorrectCount: 2,
      unansweredCount: 0,
      scorePercent: 80,
      passed: true,
      passThreshold: 50,
      timeSpentSeconds: 600,
      questionIds: ['q_econ_paid_1'],
      selectedAnswers: [0],
      gradedByServer: true,
      createdAt: now,
    });

    await setDoc(doc(db, 'leaderboard', 'student_econ_active'), {
      uid: 'student_econ_active',
      displayName: 'Kebede (0002)',
      university: 'Hawassa University',
      departmentId: 'economics',
      departmentName: 'Economics',
      bestScorePercent: 80,
      averageScorePercent: 80,
      examsCompleted: 1,
      optIn: true,
      updatedAt: now,
    });

    // Notifications
    await setDoc(doc(db, 'notifications', 'ntf_unpaid_1'), {
      id: 'ntf_unpaid_1',
      recipientUid: 'student_unpaid',
      title: 'Welcome to ETHIO EXIT PREP',
      message: 'Please complete your 300 ETB subscription.',
      type: 'registration',
      read: false,
      createdAt: now,
    });

    await setDoc(doc(db, 'notifications', 'ntf_admin_1'), {
      id: 'ntf_admin_1',
      recipientUid: 'ADMIN',
      title: 'Payment Review Required',
      message: 'Student submitted payment TX_USED_999.',
      type: 'payment',
      read: false,
      createdAt: now,
    });

    // Announcements
    await setDoc(doc(db, 'announcements', 'ann_all'), {
      id: 'ann_all',
      title: 'National Exam Schedule',
      message: 'MoE exit exam calendar published.',
      departmentId: 'ALL',
      departmentName: 'All Departments',
      createdBy: 'serekebirhan19@gmail.com',
      createdAt: now,
    });

    await setDoc(doc(db, 'announcements', 'ann_econ'), {
      id: 'ann_econ',
      title: 'Economics Econometrics Update',
      message: 'New econometrics review added.',
      departmentId: 'economics',
      departmentName: 'Economics',
      createdBy: 'esayashailu1221@gmail.com',
      createdAt: now,
    });

    await setDoc(doc(db, 'announcements', 'ann_med'), {
      id: 'ann_med',
      title: 'Medicine Clinical Rounds',
      message: 'New clinical cases uploaded.',
      departmentId: 'medicine',
      departmentName: 'Medicine',
      createdBy: 'serekebirhan19@gmail.com',
      createdAt: now,
    });
  });
}

describe('ETHIO EXIT PREP Firestore Security Rules', () => {
  before(async () => {
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: readFileSync(RULES_PATH, 'utf8'),
      },
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seedFixtureData();
  });

  after(async () => {
    await testEnv.cleanup();
  });

  it('blocks unauthenticated users from private/paid records while allowing public demo & catalog reads', async () => {
    const anon = unauthDb();

    // Allowed public reads
    await assertSucceeds(getDocs(collection(anon, 'departments')));
    await assertSucceeds(
      getDocs(query(collection(anon, 'questions'), where('isDemoSample', '==', true))),
    );

    // Denied private & paid reads
    await assertFails(getDoc(doc(anon, 'students', 'student_econ_active')));
    await assertFails(getDoc(doc(anon, 'payments', 'pay_existing')));
    await assertFails(getDoc(doc(anon, 'config', 'payment')));
    await assertFails(getDoc(doc(anon, 'studyMaterials', 'mat_econ_1')));
    await assertFails(getDoc(doc(anon, 'questions', 'q_econ_paid_1')));
    await assertFails(getDoc(doc(anon, 'questionKeys', 'q_econ_paid_1')));
    await assertFails(getDoc(doc(anon, 'mockExams', 'mock_econ_1')));
    await assertFails(getDoc(doc(anon, 'examAttempts', 'att_econ_1')));
    await assertFails(getDoc(doc(anon, 'leaderboard', 'student_econ_active')));
    await assertFails(getDoc(doc(anon, 'notifications', 'ntf_unpaid_1')));
    await assertFails(getDoc(doc(anon, 'announcements', 'ann_all')));

    // Denied writes
    await assertFails(
      setDoc(doc(anon, 'departments', 'fake_dept'), {
        id: 'fake_dept',
        name: 'Fake',
      }),
    );
  });

  it('authorizes both verified main admins (case-insensitive) and blocks unverified admins, spoofed claims, or client admin writes', async () => {
    const admin1 = adminDb('admin_1', 'SerekeBirhan19@GMAIL.COM', true);
    const admin2 = adminDb('admin_2', 'esayashailu1221@gmail.com', true);
    const unverifiedAdmin1 = adminDb('admin_unv1', 'serekebirhan19@gmail.com', false);
    const unverifiedAdmin2 = adminDb('admin_unv2', 'esayashailu1221@gmail.com', false);
    const student = studentDb('student_unpaid');
    const spoofedClaimStudent = studentDb(
      'student_spoof',
      'hacker@student.edu.et',
      true,
      { admin: true },
    );

    // Both verified main admins have full read access to protected collections
    await assertSucceeds(getDocs(collection(admin1, 'students')));
    await assertSucceeds(getDocs(collection(admin2, 'students')));
    await assertSucceeds(getDoc(doc(admin1, 'admins', 'admin_1')));
    await assertSucceeds(getDoc(doc(admin2, 'admins', 'admin_1')));

    // Client SDK writes to /admins are completely blocked (backend Admin SDK only)
    await assertFails(
      setDoc(doc(admin1, 'admins', 'admin_1'), {
        uid: 'admin_1',
        email: 'serekebirhan19@gmail.com',
        fullName: 'Sereke Birhan',
        role: 'super_admin',
        createdAt: serverTimestamp(),
      }),
    );

    // Unverified admin emails & spoofed custom claims on non-allowlisted emails fail
    await assertFails(getDocs(collection(unverifiedAdmin1, 'students')));
    await assertFails(getDocs(collection(unverifiedAdmin2, 'students')));
    await assertFails(getDocs(collection(spoofedClaimStudent, 'students')));
    await assertFails(getDoc(doc(spoofedClaimStudent, 'questionKeys', 'q_econ_paid_1')));

    // Ordinary student cannot self-promote in /admins
    await assertFails(
      setDoc(doc(student, 'admins', 'student_unpaid'), {
        uid: 'student_unpaid',
        email: 'unpaid@student.edu.et',
        fullName: 'Hacker',
        role: 'super_admin',
        createdAt: serverTimestamp(),
      }),
    );

    // Even an authorized admin cannot elevate a third unauthorized email into /admins
    await assertFails(
      setDoc(doc(admin1, 'admins', 'student_unpaid'), {
        uid: 'student_unpaid',
        email: 'unpaid@student.edu.et',
        fullName: 'Unauthorized Third Party',
        role: 'admin',
        createdAt: serverTimestamp(),
      }),
    );
  });

  it('enforces safe student profile creation and restricts self-updates', async () => {
    const newStudent = studentDb('student_new', 'new@student.edu.et', false);

    // Blocks spoofed active status or emailVerified: true
    await assertFails(
      setDoc(doc(newStudent, 'students', 'student_new'), {
        uid: 'student_new',
        studentCode: 'EEP-2026-999999',
        fullName: 'New Student',
        email: 'new@student.edu.et',
        phone: '+251944444444',
        university: 'Addis Ababa University',
        college: 'College of Business and Economics',
        departmentId: 'economics',
        departmentName: 'Economics',
        graduationYear: 2026,
        subscriptionStatus: 'active',
        subscribedDepartmentId: 'economics',
        studyStreak: 1,
        dailyGoalQuestions: 20,
        bookmarkedQuestionIds: [],
        weakQuestionIds: [],
        leaderboardOptIn: false,
        emailVerified: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );

    await assertSucceeds(
      setDoc(doc(newStudent, 'students', 'student_new'), {
        uid: 'student_new',
        studentCode: 'EEP-2026-999999',
        fullName: 'New Student',
        email: 'new@student.edu.et',
        phone: '+251944444444',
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );

    const unpaid = studentDb('student_unpaid');
    await assertSucceeds(
      updateDoc(doc(unpaid, 'students', 'student_unpaid'), {
        dailyGoalQuestions: 35,
        leaderboardOptIn: true,
        updatedAt: serverTimestamp(),
      }),
    );

    // Student cannot self-activate subscription, change department, or spoof emailVerified
    await assertFails(
      updateDoc(doc(unpaid, 'students', 'student_unpaid'), {
        subscriptionStatus: 'active',
        subscribedDepartmentId: 'economics',
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(doc(unpaid, 'students', 'student_unpaid'), {
        departmentId: 'medicine',
        departmentName: 'Medicine',
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(doc(unpaid, 'students', 'student_unpaid'), {
        emailVerified: true,
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(getDoc(doc(unpaid, 'students', 'student_econ_active')));
  });

  it('enforces 300 ETB pending payments with required receipts, blocks duplicates/forgery/suspensions, and locks approval updates to Admin SDK', async () => {
    const unpaid = studentDb('student_unpaid');
    const suspended = studentDb('student_suspended', 'suspended@student.edu.et');
    const admin2 = adminDb('admin_2', 'esayashailu1221@gmail.com', true);
    const validReceiptPath = 'storage:receipts/student_unpaid/1700000000_receipt.png';

    // Missing receipt must fail
    const noReceiptBatch = writeBatch(unpaid);
    noReceiptBatch.set(doc(unpaid, 'payments', 'pay_no_receipt'), {
      id: 'pay_no_receipt',
      studentId: 'student_unpaid',
      studentCode: 'EEP-2026-100001',
      studentName: 'Abebe Unpaid',
      studentEmail: 'unpaid@student.edu.et',
      departmentId: 'economics',
      departmentName: 'Economics',
      amountEtb: 300,
      paymentMethod: 'Telebirr',
      transactionReference: 'TX_NOREC_001',
      refKey: 'TX_NOREC_001',
      payerName: 'Abebe',
      receiptFileName: null,
      receiptUrl: null,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    noReceiptBatch.set(doc(unpaid, 'paymentRefs', 'TX_NOREC_001'), {
      refKey: 'TX_NOREC_001',
      paymentId: 'pay_no_receipt',
      studentId: 'student_unpaid',
      createdAt: serverTimestamp(),
    });
    await assertFails(noReceiptBatch.commit());

    // Forged cross-student or traversal receiptUrl must fail
    const forgedReceiptBatch = writeBatch(unpaid);
    forgedReceiptBatch.set(doc(unpaid, 'payments', 'pay_forged_rec'), {
      id: 'pay_forged_rec',
      studentId: 'student_unpaid',
      studentCode: 'EEP-2026-100001',
      studentName: 'Abebe Unpaid',
      studentEmail: 'unpaid@student.edu.et',
      departmentId: 'economics',
      departmentName: 'Economics',
      amountEtb: 300,
      paymentMethod: 'Telebirr',
      transactionReference: 'TX_FORGED_REC',
      refKey: 'TX_FORGED_REC',
      payerName: 'Abebe',
      receiptFileName: 'receipt.png',
      receiptUrl: 'storage:receipts/student_econ_active/stolen.png',
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    forgedReceiptBatch.set(doc(unpaid, 'paymentRefs', 'TX_FORGED_REC'), {
      refKey: 'TX_FORGED_REC',
      paymentId: 'pay_forged_rec',
      studentId: 'student_unpaid',
      createdAt: serverTimestamp(),
    });
    await assertFails(forgedReceiptBatch.commit());

    // Suspended student cannot submit payment
    const suspendedBatch = writeBatch(suspended);
    suspendedBatch.set(doc(suspended, 'payments', 'pay_susp_1'), {
      id: 'pay_susp_1',
      studentId: 'student_suspended',
      studentCode: 'EEP-2026-100004',
      studentName: 'Suspended User',
      studentEmail: 'suspended@student.edu.et',
      departmentId: 'economics',
      departmentName: 'Economics',
      amountEtb: 300,
      paymentMethod: 'Telebirr',
      transactionReference: 'TX_SUSP_001',
      refKey: 'TX_SUSP_001',
      payerName: 'Suspended User',
      receiptFileName: 'receipt.png',
      receiptUrl: 'storage:receipts/student_suspended/receipt.png',
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    suspendedBatch.set(doc(suspended, 'paymentRefs', 'TX_SUSP_001'), {
      refKey: 'TX_SUSP_001',
      paymentId: 'pay_susp_1',
      studentId: 'student_suspended',
      createdAt: serverTimestamp(),
    });
    await assertFails(suspendedBatch.commit());

    // Underpaying (amountEtb != 300) must fail
    const badAmtBatch = writeBatch(unpaid);
    badAmtBatch.set(doc(unpaid, 'payments', 'pay_bad_amt'), {
      id: 'pay_bad_amt',
      studentId: 'student_unpaid',
      studentCode: 'EEP-2026-100001',
      studentName: 'Abebe Unpaid',
      studentEmail: 'unpaid@student.edu.et',
      departmentId: 'economics',
      departmentName: 'Economics',
      amountEtb: 1,
      paymentMethod: 'Telebirr',
      transactionReference: 'TX_CHEAP_001',
      refKey: 'TX_CHEAP_001',
      payerName: 'Abebe',
      receiptFileName: 'receipt.png',
      receiptUrl: validReceiptPath,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    badAmtBatch.set(doc(unpaid, 'paymentRefs', 'TX_CHEAP_001'), {
      refKey: 'TX_CHEAP_001',
      paymentId: 'pay_bad_amt',
      studentId: 'student_unpaid',
      createdAt: serverTimestamp(),
    });
    await assertFails(badAmtBatch.commit());

    // Valid atomic pending 300 ETB submission with receipt
    const batch = writeBatch(unpaid);
    batch.set(doc(unpaid, 'payments', 'pay_new_1'), {
      id: 'pay_new_1',
      studentId: 'student_unpaid',
      studentCode: 'EEP-2026-100001',
      studentName: 'Abebe Unpaid',
      studentEmail: 'unpaid@student.edu.et',
      departmentId: 'economics',
      departmentName: 'Economics',
      amountEtb: 300,
      paymentMethod: 'Telebirr',
      transactionReference: 'TX_FRESH_123',
      refKey: 'TX_FRESH_123',
      payerName: 'Abebe',
      receiptFileName: '1700000000_receipt.png',
      receiptUrl: validReceiptPath,
      status: 'pending',
      adminNote: null,
      reviewedBy: null,
      reviewedByUid: null,
      reviewedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(unpaid, 'paymentRefs', 'TX_FRESH_123'), {
      refKey: 'TX_FRESH_123',
      paymentId: 'pay_new_1',
      studentId: 'student_unpaid',
      createdAt: serverTimestamp(),
    });
    batch.update(doc(unpaid, 'students', 'student_unpaid'), {
      subscriptionStatus: 'pending',
      updatedAt: serverTimestamp(),
    });
    await assertSucceeds(batch.commit());

    // Standalone payment doc without paired paymentRefs doc must fail
    await assertFails(
      setDoc(doc(unpaid, 'payments', 'pay_no_ref_1'), {
        id: 'pay_no_ref_1',
        studentId: 'student_unpaid',
        studentCode: 'EEP-2026-100001',
        studentName: 'Abebe Unpaid',
        studentEmail: 'unpaid@student.edu.et',
        departmentId: 'economics',
        departmentName: 'Economics',
        amountEtb: 300,
        paymentMethod: 'Telebirr',
        transactionReference: 'TX_NOREF_001',
        refKey: 'TX_NOREF_001',
        payerName: 'Abebe',
        receiptFileName: 'receipt.png',
        receiptUrl: validReceiptPath,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );

    // Standalone paymentRefs doc without paired payment doc must fail
    await assertFails(
      setDoc(doc(unpaid, 'paymentRefs', 'TX_ORPHAN_001'), {
        refKey: 'TX_ORPHAN_001',
        paymentId: 'pay_missing_001',
        studentId: 'student_unpaid',
        createdAt: serverTimestamp(),
      }),
    );

    // Mismatched paymentId in paymentRefs must fail getAfter() cross-document validation
    const mismatchIdBatch = writeBatch(unpaid);
    mismatchIdBatch.set(doc(unpaid, 'payments', 'pay_mismatch_1'), {
      id: 'pay_mismatch_1',
      studentId: 'student_unpaid',
      studentCode: 'EEP-2026-100001',
      studentName: 'Abebe Unpaid',
      studentEmail: 'unpaid@student.edu.et',
      departmentId: 'economics',
      departmentName: 'Economics',
      amountEtb: 300,
      paymentMethod: 'Telebirr',
      transactionReference: 'TX_MISMATCH_ID',
      refKey: 'TX_MISMATCH_ID',
      payerName: 'Abebe',
      receiptFileName: 'receipt.png',
      receiptUrl: validReceiptPath,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    mismatchIdBatch.set(doc(unpaid, 'paymentRefs', 'TX_MISMATCH_ID'), {
      refKey: 'TX_MISMATCH_ID',
      paymentId: 'pay_wrong_id',
      studentId: 'student_unpaid',
      createdAt: serverTimestamp(),
    });
    await assertFails(mismatchIdBatch.commit());

    // Mismatched studentId in paymentRefs must fail getAfter() validation
    const mismatchStudentBatch = writeBatch(unpaid);
    mismatchStudentBatch.set(doc(unpaid, 'payments', 'pay_mismatch_stu'), {
      id: 'pay_mismatch_stu',
      studentId: 'student_unpaid',
      studentCode: 'EEP-2026-100001',
      studentName: 'Abebe Unpaid',
      studentEmail: 'unpaid@student.edu.et',
      departmentId: 'economics',
      departmentName: 'Economics',
      amountEtb: 300,
      paymentMethod: 'Telebirr',
      transactionReference: 'TX_MISMATCH_STU',
      refKey: 'TX_MISMATCH_STU',
      payerName: 'Abebe',
      receiptFileName: 'receipt.png',
      receiptUrl: validReceiptPath,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    mismatchStudentBatch.set(doc(unpaid, 'paymentRefs', 'TX_MISMATCH_STU'), {
      refKey: 'TX_MISMATCH_STU',
      paymentId: 'pay_mismatch_stu',
      studentId: 'student_econ_active',
      createdAt: serverTimestamp(),
    });
    await assertFails(mismatchStudentBatch.commit());

    // Department mismatch with student profile ('medicine' vs 'economics') must fail
    const wrongDeptBatch = writeBatch(unpaid);
    wrongDeptBatch.set(doc(unpaid, 'payments', 'pay_wrong_dept'), {
      id: 'pay_wrong_dept',
      studentId: 'student_unpaid',
      studentCode: 'EEP-2026-100001',
      studentName: 'Abebe Unpaid',
      studentEmail: 'unpaid@student.edu.et',
      departmentId: 'medicine',
      departmentName: 'Medicine',
      amountEtb: 300,
      paymentMethod: 'Telebirr',
      transactionReference: 'TX_WRONG_DEPT',
      refKey: 'TX_WRONG_DEPT',
      payerName: 'Abebe',
      receiptFileName: 'receipt.png',
      receiptUrl: validReceiptPath,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    wrongDeptBatch.set(doc(unpaid, 'paymentRefs', 'TX_WRONG_DEPT'), {
      refKey: 'TX_WRONG_DEPT',
      paymentId: 'pay_wrong_dept',
      studentId: 'student_unpaid',
      createdAt: serverTimestamp(),
    });
    await assertFails(wrongDeptBatch.commit());

    // Spoofed studentName/studentEmail mismatching profile must fail
    const spoofProfileBatch = writeBatch(unpaid);
    spoofProfileBatch.set(doc(unpaid, 'payments', 'pay_spoof_profile'), {
      id: 'pay_spoof_profile',
      studentId: 'student_unpaid',
      studentCode: 'EEP-2026-100001',
      studentName: 'Spoofed Name',
      studentEmail: 'spoof@student.edu.et',
      departmentId: 'economics',
      departmentName: 'Economics',
      amountEtb: 300,
      paymentMethod: 'Telebirr',
      transactionReference: 'TX_SPOOF_PROF',
      refKey: 'TX_SPOOF_PROF',
      payerName: 'Abebe',
      receiptFileName: 'receipt.png',
      receiptUrl: validReceiptPath,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    spoofProfileBatch.set(doc(unpaid, 'paymentRefs', 'TX_SPOOF_PROF'), {
      refKey: 'TX_SPOOF_PROF',
      paymentId: 'pay_spoof_profile',
      studentId: 'student_unpaid',
      createdAt: serverTimestamp(),
    });
    await assertFails(spoofProfileBatch.commit());

    // Duplicate refKey must fail
    const dupBatch = writeBatch(unpaid);
    dupBatch.set(doc(unpaid, 'payments', 'pay_dup_1'), {
      id: 'pay_dup_1',
      studentId: 'student_unpaid',
      studentCode: 'EEP-2026-100001',
      studentName: 'Abebe Unpaid',
      studentEmail: 'unpaid@student.edu.et',
      departmentId: 'economics',
      departmentName: 'Economics',
      amountEtb: 300,
      paymentMethod: 'Telebirr',
      transactionReference: 'TX_USED_999',
      refKey: 'TX_USED_999',
      payerName: 'Abebe',
      receiptFileName: 'receipt.png',
      receiptUrl: validReceiptPath,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    dupBatch.set(doc(unpaid, 'paymentRefs', 'TX_USED_999'), {
      refKey: 'TX_USED_999',
      paymentId: 'pay_dup_1',
      studentId: 'student_unpaid',
      createdAt: serverTimestamp(),
    });
    await assertFails(dupBatch.commit());

    // Direct client SDK updates on /payments and student subscription activation are blocked (backend Admin SDK only)
    await assertFails(
      updateDoc(doc(unpaid, 'payments', 'pay_new_1'), {
        status: 'approved',
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(doc(admin2, 'payments', 'pay_new_1'), {
        status: 'approved',
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(doc(admin2, 'students', 'student_unpaid'), {
        subscriptionStatus: 'active',
        subscribedDepartmentId: 'economics',
        updatedAt: serverTimestamp(),
      }),
    );

    // Simulate trusted backend Admin SDK approval transaction
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminSdkDb = asDb(ctx);
      await runTransaction(adminSdkDb, async (tx) => {
        const payRef = doc(adminSdkDb, 'payments', 'pay_new_1');
        const paySnap = await tx.get(payRef);
        const payData = paySnap.data()!;
        const studentRef = doc(adminSdkDb, 'students', payData.studentId);
        await tx.get(studentRef);

        tx.update(payRef, {
          status: 'approved',
          adminNote: 'Verified',
          reviewedBy: 'esayashailu1221@gmail.com',
          reviewedByUid: 'admin_2',
          reviewedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.update(studentRef, {
          subscriptionStatus: 'active',
          departmentId: payData.departmentId,
          departmentName: payData.departmentName,
          subscribedDepartmentId: payData.departmentId,
          subscribedDepartmentName: payData.departmentName,
          subscriptionActivatedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(adminSdkDb, 'notifications', 'ntf_pay_approved_pay_new_1'), {
          id: 'ntf_pay_approved_pay_new_1',
          recipientUid: payData.studentId,
          title: 'Payment Approved',
          message: 'Your subscription is now active.',
          type: 'subscription',
          read: false,
          createdAt: serverTimestamp(),
        });
      });
    });

    // Student can read economics study materials immediately after backend activation, not medicine
    await assertSucceeds(
      getDocs(query(collection(unpaid, 'studyMaterials'), where('departmentId', '==', 'economics'))),
    );
    await assertFails(getDoc(doc(unpaid, 'studyMaterials', 'mat_med_1')));
  });

  it('validates department change requests and restricts reviews to backend Admin SDK', async () => {
    const unpaid = studentDb('student_unpaid');
    const suspended = studentDb('student_suspended', 'suspended@student.edu.et');
    const admin1 = adminDb('admin_1', 'serekebirhan19@gmail.com', true);

    await assertSucceeds(
      setDoc(doc(unpaid, 'departmentChangeRequests', 'dcr_valid_1'), {
        id: 'dcr_valid_1',
        studentId: 'student_unpaid',
        studentName: 'Abebe Unpaid',
        studentEmail: 'unpaid@student.edu.et',
        currentDepartmentId: 'economics',
        currentDepartmentName: 'Economics',
        requestedDepartmentId: 'medicine',
        requestedDepartmentName: 'Medicine',
        reason: 'Transferred academic registration to Medicine this semester.',
        status: 'pending',
        adminNote: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );

    // Suspended student and client-side review updates are denied
    await assertFails(
      setDoc(doc(suspended, 'departmentChangeRequests', 'dcr_susp_1'), {
        id: 'dcr_susp_1',
        studentId: 'student_suspended',
        studentName: 'Suspended User',
        studentEmail: 'suspended@student.edu.et',
        currentDepartmentId: 'economics',
        requestedDepartmentId: 'medicine',
        requestedDepartmentName: 'Medicine',
        reason: 'Attempting switch while suspended.',
        status: 'pending',
        adminNote: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(doc(admin1, 'departmentChangeRequests', 'dcr_valid_1'), {
        status: 'approved',
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it('enforces department isolation and keeps paid answer keys (/questionKeys) admin-only', async () => {
    const anon = unauthDb();
    const unpaid = studentDb('student_unpaid');
    const econActive = studentDb('student_econ_active');
    const admin = adminDb();

    // Public demo sample readable by anyone; paid content blocked for unauth/unpaid
    await assertSucceeds(
      getDocs(query(collection(anon, 'questions'), where('isDemoSample', '==', true))),
    );
    await assertFails(getDoc(doc(anon, 'questions', 'q_econ_paid_1')));
    await assertFails(getDoc(doc(unpaid, 'studyMaterials', 'mat_econ_1')));
    await assertFails(getDoc(doc(unpaid, 'mockExams', 'mock_econ_1')));

    // Active economics subscriber accesses economics, blocked from medicine and questionKeys
    await assertSucceeds(
      getDocs(query(collection(econActive, 'studyMaterials'), where('departmentId', '==', 'economics'))),
    );
    await assertSucceeds(
      getDocs(query(collection(econActive, 'questions'), where('departmentId', '==', 'economics'))),
    );
    await assertSucceeds(
      getDocs(query(collection(econActive, 'mockExams'), where('departmentId', '==', 'economics'))),
    );

    await assertFails(getDoc(doc(econActive, 'studyMaterials', 'mat_med_1')));
    await assertFails(getDoc(doc(econActive, 'questions', 'q_med_paid_1')));
    await assertFails(getDoc(doc(econActive, 'mockExams', 'mock_med_1')));
    await assertFails(getDoc(doc(econActive, 'questionKeys', 'q_econ_paid_1')));

    // Admin can read questionKeys, and cannot leak correctIndex onto paid /questions doc
    await assertSucceeds(getDoc(doc(admin, 'questionKeys', 'q_econ_paid_1')));
    await assertFails(
      setDoc(doc(admin, 'questions', 'q_leak_test'), {
        id: 'q_leak_test',
        departmentId: 'economics',
        departmentName: 'Economics',
        subject: 'Econometrics',
        difficulty: 'Foundation',
        sourceType: 'Original Practice Material',
        questionText: 'Sample paid question that mistakenly includes answer?',
        options: ['A', 'B', 'C', 'D'],
        correctIndex: 0,
        explanation: 'Should be rejected by rule.',
        relatedConcepts: ['OLS'],
        isDemoSample: false,
        createdAt: serverTimestamp(),
      }),
    );
  });

  it('blocks client tampering with examAttempts and leaderboard', async () => {
    const econActive = studentDb('student_econ_active');
    const medActive = studentDb('student_med_active');

    await assertSucceeds(
      getDocs(
        query(collection(econActive, 'examAttempts'), where('studentId', '==', 'student_econ_active')),
      ),
    );
    await assertFails(getDoc(doc(medActive, 'examAttempts', 'att_econ_1')));

    // Students cannot forge exam results or leaderboard scores
    await assertFails(
      setDoc(doc(econActive, 'examAttempts', 'att_forged'), {
        id: 'att_forged',
        studentId: 'student_econ_active',
        departmentId: 'economics',
        departmentName: 'Economics',
        examTitle: 'Forged Exam',
        mode: 'Timed Mock',
        totalQuestions: 10,
        correctCount: 10,
        incorrectCount: 0,
        unansweredCount: 0,
        scorePercent: 100,
        passed: true,
        passThreshold: 50,
        timeSpentSeconds: 10,
        questionIds: ['q_econ_paid_1'],
        selectedAnswers: [0],
        createdAt: serverTimestamp(),
      }),
    );

    await assertFails(
      updateDoc(doc(econActive, 'leaderboard', 'student_econ_active'), {
        bestScorePercent: 100,
        examsCompleted: 99,
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      setDoc(doc(medActive, 'leaderboard', 'student_med_active'), {
        uid: 'student_med_active',
        displayName: 'Cheater',
        departmentId: 'medicine',
        bestScorePercent: 100,
        averageScorePercent: 100,
        examsCompleted: 50,
        optIn: true,
        updatedAt: serverTimestamp(),
      }),
    );

    await assertSucceeds(
      getDocs(
        query(
          collection(econActive, 'leaderboard'),
          where('optIn', '==', true),
          where('departmentId', '==', 'economics'),
        ),
      ),
    );
  });

  it('prevents student notification forging and validates global (ALL) and department announcements', async () => {
    const unpaid = studentDb('student_unpaid');
    const econActive = studentDb('student_econ_active');
    const admin1 = adminDb('admin_1', 'serekebirhan19@gmail.com', true);
    const admin2 = adminDb('admin_2', 'esayashailu1221@gmail.com', true);

    // Students cannot create ADMIN or self notifications
    await assertFails(
      setDoc(doc(unpaid, 'notifications', 'ntf_spam_admin'), {
        id: 'ntf_spam_admin',
        recipientUid: 'ADMIN',
        title: 'Fake Payment',
        message: 'Approve me!',
        type: 'payment',
        read: false,
        createdAt: serverTimestamp(),
      }),
    );
    await assertFails(getDoc(doc(unpaid, 'notifications', 'ntf_admin_1')));

    // Student can read own notification and mark read: true, cannot tamper title/message
    await assertSucceeds(
      updateDoc(doc(unpaid, 'notifications', 'ntf_unpaid_1'), { read: true }),
    );
    await assertFails(
      updateDoc(doc(unpaid, 'notifications', 'ntf_unpaid_1'), { title: 'Hacked' }),
    );

    // Notifications are Admin-SDK-created only (even admin client SDK cannot forge them)
    await assertFails(
      setDoc(doc(admin1, 'notifications', 'ntf_admin_issued'), {
        id: 'ntf_admin_issued',
        recipientUid: 'student_unpaid',
        title: 'Account Reviewed',
        message: 'Action completed.',
        type: 'system',
        read: false,
        createdAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(getDoc(doc(admin1, 'notifications', 'ntf_admin_1')));

    // Admin announcement validation: ALL and existing departmentId succeed; invalid departmentId fails
    await assertSucceeds(
      setDoc(doc(admin1, 'announcements', 'ann_global_new'), {
        id: 'ann_global_new',
        title: 'System Maintenance',
        message: 'Scheduled updates tonight at 23:00 EAT.',
        departmentId: 'ALL',
        departmentName: 'All Departments',
        createdBy: 'serekebirhan19@gmail.com',
        createdAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(
      setDoc(doc(admin2, 'announcements', 'ann_econ_new'), {
        id: 'ann_econ_new',
        title: 'Econometrics Live Mock',
        message: 'Timed Econometrics mock open now.',
        departmentId: 'economics',
        departmentName: 'Economics',
        createdBy: 'esayashailu1221@gmail.com',
        createdAt: serverTimestamp(),
      }),
    );
    await assertFails(
      setDoc(doc(admin1, 'announcements', 'ann_invalid_dept'), {
        id: 'ann_invalid_dept',
        title: 'Invalid Dept',
        message: 'Should fail because department does not exist.',
        departmentId: 'nonexistent_dept_999',
        departmentName: 'Unknown',
        createdBy: 'serekebirhan19@gmail.com',
        createdAt: serverTimestamp(),
      }),
    );
    await assertFails(
      setDoc(doc(econActive, 'announcements', 'ann_student_spam'), {
        id: 'ann_student_spam',
        title: 'Student Spam',
        message: 'Unauthorized student announcement.',
        departmentId: 'ALL',
        createdBy: 'econ@student.edu.et',
        createdAt: serverTimestamp(),
      }),
    );

    // Announcements read: ALL readable by signed-in, dept announcement readable only by active subscriber of that dept
    await assertSucceeds(
      getDocs(query(collection(unpaid, 'announcements'), where('departmentId', '==', 'ALL'))),
    );
    await assertFails(
      getDocs(query(collection(unpaid, 'announcements'), where('departmentId', '==', 'economics'))),
    );
    await assertSucceeds(
      getDocs(query(collection(econActive, 'announcements'), where('departmentId', '==', 'economics'))),
    );
    await assertFails(
      getDocs(query(collection(econActive, 'announcements'), where('departmentId', '==', 'medicine'))),
    );
    await assertFails(getDocs(collection(econActive, 'announcements')));
  });

  it('denies access to unknown collections via global default-deny rule', async () => {
    const econActive = studentDb('student_econ_active');
    await assertFails(getDoc(doc(unauthDb(), 'internalAudit', 'doc_1')));
    await assertFails(setDoc(doc(econActive, 'internalAudit', 'doc_1'), { test: true }));
    await assertFails(deleteDoc(doc(econActive, 'departments', 'economics')));
  });
});
