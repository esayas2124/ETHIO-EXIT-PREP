import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeNextStatusAfterSuspensionToggle,
  detectReceiptFileSignature,
  isAuthorizedAdminClaims,
  isAuthorizedAdminEmail,
  isValidDocId,
  isValidEmailAddress,
  isValidPdfBuffer,
  isValidReceiptPathForStudent,
  mergeAdminCustomClaims,
  resolveAuthoritativePassThreshold,
  stripHeaderControlChars,
  validateAiGeneratedQuestions,
  validateExamSubmissionInputs,
} from '../server/securityHelpers';

describe('ETHIO EXIT PREP Backend Security Invariants', () => {
  it('authorizes both verified admin emails (case-insensitive) and rejects unverified or third-party claims', () => {
    assert.equal(isAuthorizedAdminEmail('serekebirhan19@gmail.com'), true);
    assert.equal(isAuthorizedAdminEmail('SerekeBirhan19@GMAIL.COM'), true);
    assert.equal(isAuthorizedAdminEmail('esayashailu1221@gmail.com'), true);
    assert.equal(isAuthorizedAdminEmail('EsayasHailu1221@Gmail.com'), true);
    assert.equal(isAuthorizedAdminEmail('student@aau.edu.et'), false);

    assert.equal(
      isAuthorizedAdminClaims({ email: 'serekebirhan19@gmail.com', email_verified: true }),
      true,
    );
    assert.equal(
      isAuthorizedAdminClaims({ email: 'EsayasHailu1221@gmail.com', email_verified: true }),
      true,
    );
    assert.equal(
      isAuthorizedAdminClaims({ email: 'serekebirhan19@gmail.com', email_verified: false }),
      false,
    );
    assert.equal(
      isAuthorizedAdminClaims({ email: 'attacker@gmail.com', email_verified: true, admin: true }),
      false,
    );
  });

  it('merges admin custom claims without wiping unrelated existing claims', () => {
    const merged = mergeAdminCustomClaims({ departmentScope: 'all', customTag: 'founder' });
    assert.equal(merged.departmentScope, 'all');
    assert.equal(merged.customTag, 'founder');
    assert.equal(merged.admin, true);
    assert.equal(merged.role, 'super_admin');
  });

  it('sanitizes header control characters and enforces strict email and document ID validation', () => {
    assert.equal(isValidDocId('pay_1234abcd-EF'), true);
    assert.equal(isValidDocId('../etc/passwd'), false);
    assert.equal(isValidDocId('pay/123'), false);

    assert.equal(isValidEmailAddress('student@aau.edu.et'), true);
    assert.equal(isValidEmailAddress('victim@aau.edu.et\r\nBcc:evil@x.com'), false);
    assert.equal(stripHeaderControlChars('Hello\r\nBcc: attacker@evil.com\0'), 'Hello Bcc: attacker@evil.com');
  });

  it('enforces magic-byte file validation and rejects MIME-spoofed receipt/PDF uploads', () => {
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const validJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const validWebp = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');
    const validPdf = Buffer.from('%PDF-1.7\n1 0 obj', 'ascii');
    const spoofedExeAsPdf = Buffer.from('MZ\x90\x00\x03\x00\x00\x00', 'latin1');
    const spoofedHtmlAsPng = Buffer.from('<script>alert(1)</script>', 'utf8');

    assert.equal(detectReceiptFileSignature(validPng), 'image/png');
    assert.equal(detectReceiptFileSignature(validJpg), 'image/jpeg');
    assert.equal(detectReceiptFileSignature(validWebp), 'image/webp');
    assert.equal(detectReceiptFileSignature(validPdf), 'application/pdf');
    assert.equal(isValidPdfBuffer(validPdf), true);

    assert.equal(detectReceiptFileSignature(spoofedExeAsPdf), null);
    assert.equal(detectReceiptFileSignature(spoofedHtmlAsPng), null);
    assert.equal(isValidPdfBuffer(spoofedExeAsPdf), false);
  });

  it('restricts payment receipt paths strictly to the owning student UID and blocks traversal', () => {
    assert.equal(
      isValidReceiptPathForStudent('storage:receipts/stu_1/170000_receipt.png', 'stu_1'),
      true,
    );
    assert.equal(
      isValidReceiptPathForStudent('/api/files/receipts/stu_1_170000_receipt.pdf', 'stu_1'),
      true,
    );
    assert.equal(
      isValidReceiptPathForStudent('storage:receipts/stu_2/stolen.png', 'stu_1'),
      false,
    );
    assert.equal(
      isValidReceiptPathForStudent('storage:receipts/stu_1/../stu_2/stolen.png', 'stu_1'),
      false,
    );
  });

  it('blocks duplicate question IDs, malformed exam inputs, and client pass-threshold overrides', () => {
    const dupAttempt = validateExamSubmissionInputs(['q_1', 'q_1'], [0, 0]);
    assert.equal(dupAttempt.ok, false);

    const outOfRange = validateExamSubmissionInputs(['q_1', 'q_2'], [0, 9]);
    assert.equal(outOfRange.ok, false);

    const validAttempt = validateExamSubmissionInputs(['q_1', 'q_2'], [1, -1]);
    assert.equal(validAttempt.ok, true);

    assert.equal(
      resolveAuthoritativePassThreshold({ mockThresholdPercent: 60, deptThresholdPercent: 50 }),
      60,
    );
    assert.equal(
      resolveAuthoritativePassThreshold({ mockThresholdPercent: undefined, deptThresholdPercent: 10 }),
      40,
    );
    assert.equal(
      resolveAuthoritativePassThreshold({ mockThresholdPercent: 99, deptThresholdPercent: 50 }),
      90,
    );
  });

  it('validates structured AI question output and prevents unpaid account activation on unsuspend', () => {
    assert.throws(() => validateAiGeneratedQuestions([{ questionText: 'short', options: ['a'], correctIndex: 5 }]));
    const parsed = validateAiGeneratedQuestions([
      {
        questionText: 'Which macroeconomic curve traces goods-market equilibrium?',
        options: ['IS curve', 'LM curve', 'Phillips curve', 'Lorenz curve'],
        correctIndex: 0,
        explanation: 'The IS curve shows combinations of interest rate and output where planned spending equals output.',
      },
    ]);
    assert.equal(parsed.length, 1);

    assert.equal(
      computeNextStatusAfterSuspensionToggle({ action: 'suspend', hasApprovedPaymentForDepartment: true }),
      'suspended',
    );
    assert.equal(
      computeNextStatusAfterSuspensionToggle({ action: 'unsuspend', hasApprovedPaymentForDepartment: true }),
      'active',
    );
    assert.equal(
      computeNextStatusAfterSuspensionToggle({ action: 'unsuspend', hasApprovedPaymentForDepartment: false }),
      'none',
    );
  });
});
