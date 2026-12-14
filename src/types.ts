export type SubscriptionStatus = 'none' | 'pending' | 'active' | 'rejected' | 'suspended';

export type PaymentMethod =
  | 'Telebirr'
  | 'CBE Birr'
  | 'Commercial Bank of Ethiopia'
  | 'Other Local Gateway';

export type PaymentStatus = 'pending' | 'approved' | 'rejected';

export type MaterialSourceType =
  | 'Official Previous Exam'
  | 'University Material'
  | 'Original Practice Material'
  | 'AI-Generated Model Material';

export type QuestionSourceType =
  | 'Official Previous Exam'
  | 'University Material'
  | 'Original Practice Material'
  | 'AI-Generated Model Question';

export type QuestionDifficulty =
  | 'Foundation'
  | 'Intermediate'
  | 'Exit Exam Standard'
  | 'Challenging';

export type PageRoute =
  | 'home'
  | 'about'
  | 'how-it-works'
  | 'departments'
  | 'pricing'
  | 'register'
  | 'login'
  | 'dashboard'
  | 'materials'
  | 'exams'
  | 'results'
  | 'ai-assistant'
  | 'profile'
  | 'payments'
  | 'notifications'
  | 'contact'
  | 'faq'
  | 'privacy'
  | 'terms'
  | 'admin-login'
  | 'admin';

export interface StudentProfile {
  uid: string;
  studentCode: string;
  fullName: string;
  email: string;
  phone: string;
  university: string;
  college: string;
  departmentId: string;
  departmentName: string;
  graduationYear: number;
  subscriptionStatus: SubscriptionStatus;
  subscribedDepartmentId: string | null;
  subscribedDepartmentName: string | null;
  subscriptionActivatedAt?: unknown;
  studyStreak: number;
  dailyGoalQuestions: number;
  bookmarkedQuestionIds: string[];
  weakQuestionIds: string[];
  leaderboardOptIn: boolean;
  emailVerified?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PaymentConfig {
  accountHolder: string;
  bankName: string;
  bankAccountNumber: string;
  telebirrNumber: string;
  cbeBirrNumber?: string;
  subscriptionFeeEtb: number;
  adminEmail: string;
  instructions?: string;
  updatedAt?: unknown;
}

export interface Department {
  id: string;
  name: string;
  faculty: string;
  code: string;
  description: string;
  coreCourses: string[];
  passThreshold: number;
  examDurationMinutes: number;
  isActive: boolean;
  updatedAt?: unknown;
}

export interface PaymentRecord {
  id: string;
  studentId: string;
  studentCode?: string;
  studentName: string;
  studentEmail: string;
  departmentId: string;
  departmentName: string;
  amountEtb: number;
  paymentMethod: PaymentMethod;
  transactionReference: string;
  refKey: string;
  payerName: string;
  receiptFileName?: string | null;
  receiptUrl?: string | null;
  status: PaymentStatus;
  adminNote?: string | null;
  reviewedBy?: string | null;
  reviewedByUid?: string | null;
  reviewedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DepartmentChangeRequest {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  currentDepartmentId: string;
  currentDepartmentName?: string;
  requestedDepartmentId: string;
  requestedDepartmentName: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  reviewedBy?: string | null;
  reviewedByUid?: string | null;
  reviewedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StudyMaterial {
  id: string;
  departmentId: string;
  departmentName: string;
  subject: string;
  category: string;
  sourceType: MaterialSourceType;
  title: string;
  description: string;
  contentBody: string;
  keyConcepts: string[];
  fileUrl?: string;
  year?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ExamQuestion {
  id: string;
  departmentId: string;
  departmentName: string;
  subject: string;
  topic?: string;
  difficulty: QuestionDifficulty;
  sourceType: QuestionSourceType;
  examYear?: number;
  questionText: string;
  options: string[];
  correctIndex?: number;
  explanation?: string;
  distractorRationales?: string[];
  relatedConcepts: string[];
  materialReference?: string;
  isDemoSample: boolean;
  createdAt?: unknown;
}

export interface ServerReviewKey {
  correctIndex: number;
  explanation: string;
  distractorRationales: string[];
  materialReference?: string | null;
}

export interface PracticeCheckResult {
  questionId: string;
  isCorrect: boolean;
  correctIndex: number;
  explanation: string;
  distractorRationales: string[];
  materialReference?: string | null;
}

export interface MockExam {
  id: string;
  departmentId: string;
  departmentName: string;
  title: string;
  subject: string;
  description?: string;
  difficulty: 'Mixed' | QuestionDifficulty;
  questionCount: number;
  durationMinutes: number;
  passThresholdPercent: number;
  isWeeklyMock: boolean;
  createdAt?: unknown;
}

export interface ExamAttempt {
  id: string;
  studentId: string;
  studentName?: string;
  departmentId: string;
  departmentName: string;
  examTitle: string;
  subject?: string;
  mode: 'Timed Mock' | 'Practice Mode' | 'Daily Question';
  totalQuestions: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  scorePercent: number;
  passed: boolean;
  passThreshold: number;
  timeSpentSeconds: number;
  questionIds: string[];
  selectedAnswers: number[];
  gradedByServer?: boolean;
  createdAt?: unknown;
}

export interface LeaderboardEntry {
  uid: string;
  displayName: string;
  university?: string;
  departmentId: string;
  departmentName?: string;
  bestScorePercent: number;
  averageScorePercent: number;
  examsCompleted: number;
  optIn: boolean;
  updatedAt?: unknown;
}

export interface NotificationItem {
  id: string;
  recipientUid: string;
  title: string;
  message: string;
  type: 'registration' | 'payment' | 'subscription' | 'material' | 'exam' | 'support' | 'system';
  read: boolean;
  createdAt?: unknown;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  message: string;
  departmentId: string;
  departmentName?: string;
  createdBy: string;
  createdAt?: unknown;
}

export interface SupportRequest {
  id: string;
  studentId?: string;
  name: string;
  email: string;
  departmentName?: string;
  subject: string;
  message: string;
  status: 'open' | 'in_review' | 'resolved';
  adminReply?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}
