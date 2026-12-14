# Security Specification — ETHIO EXIT PREP

## 1. Data Invariants
1. **Strict Department Isolation**: A student can ONLY read `studyMaterials`, `questions` (non-demo), and `mockExams` where `resource.data.departmentId == student.subscribedDepartmentId` AND `student.subscriptionStatus == 'active'`.
2. **No Client-Side Activation or Privilege Escalation**: Neither students nor browser clients may create `/students/{uid}` with `subscriptionStatus != 'none'` or `subscribedDepartmentId != null`, nor modify `subscriptionStatus` (`active`, `rejected`, `suspended`), `subscribedDepartmentId`, `subscribedDepartmentName`, `subscriptionActivatedAt`, `departmentId`, `departmentName`, `email`, `uid`, `emailVerified`, `weakQuestionIds`, or `studyStreak` via client Firestore writes.
3. **No Self-Department Switching**: A student cannot change `departmentId` or `subscribedDepartmentId` directly. Department changes require a `/departmentChangeRequests/{requestId}` reviewed via a trusted backend Admin SDK transaction, resetting subscription status to `'none'` until a new 300 ETB payment is approved.
4. **Server-Authoritative Payment Verification**: A student can only create `/payments/{paymentId}` with `status == 'pending'`, `amountEtb == 300`, `studentId == request.auth.uid`, matching profile department/identity, a non-suspended profile, and a valid uploaded receipt (`receiptFileName` + `receiptUrl`). All client `update`/`delete` writes on `/payments` are denied (`if false`); only trusted backend Admin SDK transactions (`approvePayment` / `rejectPayment`) transition payment status and activate the matching student's subscription.
5. **Duplicate Transaction Reference Prevention**: Every payment creation requires a paired `/paymentRefs/{refKey}` created atomically where `!exists(...)` and verified bidirectionally via `getAfter(...)`, preventing reuse of transaction references.
6. **Verified Dual-Admin Authorization**: Administrator privileges are restricted exclusively to verified Firebase Authentication accounts (`request.auth.token.email_verified == true` and non-disabled Auth user) for `serekebirhan19@gmail.com` and `esayashailu1221@gmail.com`, backed by merged Admin SDK custom claims (`{ admin: true, role: 'super_admin' }`) and `/admins/{uid}` (client writes denied).
7. **Server-Side Grading & Leaderboard Integrity**: Paid answer keys live in `/questionKeys` (admin/server only). `/examAttempts` and `/leaderboard` deny all client writes (`if false`), and trusted backend grading rejects duplicate `questionIds`, verifies department/mock exam `passThreshold` server-side, and computes leaderboard metrics exclusively from verified attempts.
8. **Notification Integrity**: Client creation of `/notifications` is denied (`if false`); students may only read their own notifications and mark unread notifications `read: true`.
9. **Private Storage & Non-Tokenized Delivery**: Study PDFs (`/materials/{departmentId}/{fileName}`) and receipts (`/receipts/{uid}/{fileName}`) disable directory listing for students, validate path segments, and are delivered via authenticated `getBlob()` or token-authenticated Express streaming rather than permanent unexpiring `getDownloadURL` tokens.
10. **Strict Key & Size Limits**: Every write runs strict `keys().hasAll(...)`, `keys().hasOnly(...)`, `.size()` bounds, regex path checks, and magic-byte inspection on server uploads.

## 2. Adversarial Scenarios Enforced
1. **Privilege Escalation on Signup**: Student sends `POST /students/{uid}` with `subscriptionStatus: 'active'`, `subscribedDepartmentId: 'economics'`. -> `PERMISSION_DENIED`.
2. **Self-Activation Update**: Student updates `/students/{uid}` adding `subscriptionStatus: 'active'`. -> `PERMISSION_DENIED`.
3. **Browser-Side Admin Bypass**: Even a signed-in admin attempting client-SDK `updateDoc` on `/payments/{id}` or `/students/{uid}` (`subscriptionStatus`) without backend transaction -> `PERMISSION_DENIED`.
4. **Cross-Department Content Scrape**: Active Economics student queries `/studyMaterials` or `/questions` with `departmentId == 'medicine'`. -> `PERMISSION_DENIED`.
5. **Unpaid Content Access**: Student with `subscriptionStatus == 'pending'` or `'suspended'` attempts `get` on `/studyMaterials/{id}`. -> `PERMISSION_DENIED`.
6. **Self-Approved or Underpaid Payment**: Student creates `/payments/{id}` with `status: 'approved'` or `amountEtb: 10` or missing receipt. -> `PERMISSION_DENIED`.
7. **Duplicate Transaction Reference**: Student creates `/paymentRefs/REF123` when it already exists or without paired `/payments` doc. -> `PERMISSION_DENIED`.
8. **Duplicate Question ID Inflation**: Student submits `[q1, q1, q1]` to exam grading endpoint. -> `400 / invalid-argument`.
9. **Spoofed Custom Claim / Unverified Admin**: Account with `{ admin: true }` claim on non-allowlisted email, or allowlisted email with `email_verified: false`. -> `PERMISSION_DENIED`.
10. **Notification Spoofing**: Student creates `/notifications/{id}` targeting `'ADMIN'` or triggers `/api/email/notify` with forged `context`. -> `PERMISSION_DENIED / 403`.
11. **Storage Token Bypass & MIME Spoofing**: Executable file renamed `.pdf`/`.png` uploaded to `/api/uploads/*`. -> `400 Invalid file signature`.
12. **Resource Exhaustion / ID Poisoning**: Document with oversized ID, body, or array exceeding bounds. -> `PERMISSION_DENIED`.
