# Security Summary

This walkthrough documents the security audit and hardening completed across **ETHIO EXIT PREP** (Firebase project `ethio-exit-prep-21`), covering Cloud Firestore rules, Firebase Storage rules, Cloud Functions, the Express API server, Resend email dispatch, and the React client.

## Key Risks Identified & Remediated

1. **Client-Side Privilege & Workflow Bypasses**
   - *Before*: `firestore.rules` allowed client-side updates on `/students/{uid}` via an `isAdmin()` branch, `AdminDashboardPage.tsx` still contained client-side Firestore fallbacks and an unpaid "Activate" action, and `/admins` and `/notifications` lacked strict client write lockouts.
   - *After*:
     - `/admins/{uid}` (`create/update/delete`), `/payments/{paymentId}` (`update/delete`), `/paymentRefs/{refKey}` (`update/delete`), `/departmentChangeRequests/{requestId}` (`update/delete`), `/examAttempts/{attemptId}` (`create/update/delete`), `/leaderboard/{uid}` (`create/update/delete`), `/notifications/{notificationId}` (`create`), and `/students/{uid}` (`delete`) are locked to `if false` in `firestore.rules`.
     - `/students/{uid}` client updates are limited strictly to safe student profile/study preferences (`fullName`, `phone`, `university`, `college`, `graduationYear`, `dailyGoalQuestions`, `bookmarkedQuestionIds`, `leaderboardOptIn`, `updatedAt`) and transitioning `subscriptionStatus` from `none`/`rejected` to `pending`.
     - Admin approval/rejection of payments, department-change reviews, and account suspension toggles now execute strictly through backend Admin SDK transactions (`/api/admin/*` and Firebase Cloud Functions `approvePayment`, `rejectPayment`, `reviewDepartmentChangeRequest`, `setStudentAccountSuspension`), with zero client Firestore fallback writes.
     - Unsuspending an account verifies an actual `approved` payment record for the student's current department before restoring `active` status (otherwise restoring `none`).

2. **Case-Sensitivity, Email Verification & Disabled Account Checks**
   - *Before*: `firestore.rules` and `storage.rules` checked exact lowercase strings without `.lower()`, risking mismatch if Firebase Auth token emails carried mixed casing; backend token checks did not consistently enforce enabled (`disabled === false`) Auth accounts or merge custom claims safely.
   - *After*:
     - Both `firestore.rules` and `storage.rules` normalize `request.auth.token.email.lower()` against `['serekebirhan19@gmail.com', 'esayashailu1221@gmail.com']` with `request.auth.token.email_verified == true`.
     - Cloud Functions (`assertEnabledUser`, `assertVerifiedEnabledAdmin`) and Express middleware enforce `email_verified === true` and verify the Firebase Auth record is not disabled (`!userRecord.disabled`).
     - `syncAdminCustomClaims` and `bootstrapAuthorizedAdmins` merge `{ admin: true, role: 'super_admin' }` onto existing custom claims instead of overwriting unrelated claims.

3. **300 ETB Payment & Receipt Integrity**
   - *Before*: Receipt upload was optional in the UI and not enforced as mandatory in `firestore.rules`; student department or suspended status wasn't consistently cross-checked against `/students/{uid}` and `/departments/{deptId}`.
   - *After*:
     - `firestore.rules` requires `amountEtb == 300`, `status == 'pending'`, active target department, non-suspended student profile matching `studentName`/`studentEmail`/`departmentId`/`departmentName`, a valid `receiptFileName`, a student-scoped `receiptUrl` (`storage:receipts/{uid}/...` or `/api/files/receipts/{uid}_...`), and bidirectional `getAfter()`/`existsAfter()` consistency with `/paymentRefs/{refKey}` to prevent duplicate reference reuse.
     - `SubscriptionPage.tsx` and `firestoreService.ts` enforce mandatory receipt attachment before submission.

4. **File Upload Spoofing, Directory Listing & Tokenized Download URLs**
   - *Before*: Express file endpoints lacked magic-byte inspection; Storage rules permitted listing paths on materials/receipts if misconfigured; client downloads used long-lived `getDownloadURL` tokens.
   - *After*:
     - `server.ts` inspects uploaded file headers via magic bytes (`detectReceiptFileSignature`, `isValidPdfBuffer`) to reject MIME-spoofed payloads (e.g., HTML or executables renamed to PNG/PDF), strips path traversal segments (`..`), and enforces strict ownership/subscription authorization on download.
     - `storage.rules` rejects empty (`size == 0`) or oversized files, restricts `list` on `/materials` and `/receipts` to verified admins only, blocks suspended students from uploading receipts, and forbids receipt deletion by students.
     - Frontend `apiClient.ts` uses authenticated Firebase `getBlob` + short-lived in-memory `URL.createObjectURL` blobs with `URL.revokeObjectURL` cleanup instead of exposing persistent `getDownloadURL` links.

5. **Exam Grading Integrity & Rate Limiting**
   - *Before*: Duplicate question IDs in an exam submission could inflate scores, clients supplied `passThreshold` in request payloads, and rate limiting lived solely in memory.
   - *After*:
     - `validateExamSubmissionInputs` rejects duplicate question IDs, mismatched array lengths, and out-of-range answer indices.
     - `gradeExamSubmission` (Cloud Function) and `/api/exams/grade` (Express) compute the authoritative pass threshold on the server from `/mockExams/{mockExamId}` or `/departments/{departmentId}` (clamped `40..90`), ignoring client-supplied thresholds.
     - Express `/api/*` routes enforce strict CORS allowlisting, security response headers (without `X-Frame-Options` so the embedded preview frame keeps working), and Firestore-backed rate limiting with in-memory fallback (`server.ts`).
     - `emailService.ts` strips `\r`/`\n`/null control characters and rejects malformed addresses before sending via Resend.

---

## PoC Verification

### 1. Backend Security Invariants Unit Suite (`npx tsx --test tests/backend.security.test.ts`)
- **Command Run**: `npx tsx --test tests/backend.security.test.ts`
- **Outcome**: **Passed (7/7 subtests, 0 failures)**.
- **Verified Behaviors**:
  - **Admin Email Case-Insensitivity & Spoof Rejection**: Verified `SerekeBirhan19@GMAIL.COM` and `EsayasHailu1221@Gmail.com` with `email_verified: true` pass, while `email_verified: false` or `attacker@gmail.com` with `{ admin: true }` is rejected.
  - **Claim Preservation**: Confirmed `mergeAdminCustomClaims` retains pre-existing claims (`departmentScope`, `customTag`) alongside `{ admin: true, role: 'super_admin' }`.
  - **Email & Document ID Sanitization**: Confirmed `../etc/passwd`, `pay/123`, and `\r\nBcc:...` injection strings are rejected/stripped.
  - **Magic-Byte Inspection**: Verified valid PNG/JPEG/WEBP/PDF buffers pass while executable (`MZ...`) and script (`<script>`) buffers masquerading as receipts/PDFs return `null`/`false`.
  - **Receipt Path Isolation**: Confirmed `storage:receipts/stu_2/stolen.png` and `storage:receipts/stu_1/../stu_2/stolen.png` are rejected when `uid === 'stu_1'`.
  - **Exam Anti-Tampering**: Verified duplicate question IDs (`['q_1', 'q_1']`) and out-of-range answers fail validation, and `resolveAuthoritativePassThreshold` derives clamped server thresholds from mock/department configs rather than client values.
  - **Suspension Safety & AI Output Guard**: Confirmed `unsuspend` returns `'none'` (never `'active'`) when no approved payment exists for the department, and invalid AI question payloads throw validation errors.

### 2. Static Rules, Cloud Functions & Application Build Checks
- **Firestore Rules ESLint**: `npx eslint firestore.rules` — **Passed (exit code 0)**.
- **Cloud Functions TypeScript Build**: `npm --prefix functions install --no-audit --no-fund && npm --prefix functions run build` — **Passed (exit code 0)**.
- **Client & TypeScript Verification**: `compile_applet` (`vite build`) and `lint_applet` (`tsc --noEmit`) — run together as final verification check.

### 3. Firebase Emulator Rule Tests (Not Executed Here — Java Missing)
- The container lacks a Java runtime (`which java` -> `java: not found`), which `firebase emulators:exec` requires to start Firestore and Storage Emulators.
- Expanded emulator test suites are ready in `tests/firestore.rules.test.ts` and `tests/storage.rules.test.ts` and should be executed locally or in CI with Java 11+:
  - `npm run test:rules`
  - `npm run test:storage`
