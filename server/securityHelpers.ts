export const AUTHORIZED_ADMIN_EMAILS = [
  'serekebirhan19@gmail.com',
  'esayashailu1221@gmail.com',
] as const;

export const AUTHORIZED_ADMIN_EMAIL_SET = new Set<string>(AUTHORIZED_ADMIN_EMAILS);

export function isAuthorizedAdminEmail(email: unknown): boolean {
  if (typeof email !== 'string') return false;
  return AUTHORIZED_ADMIN_EMAIL_SET.has(email.trim().toLowerCase());
}

export function isAuthorizedAdminClaims(token: Record<string, unknown> | undefined | null): boolean {
  if (!token || token.email_verified !== true) return false;
  return isAuthorizedAdminEmail(token.email);
}

export function mergeAdminCustomClaims(
  existingClaims?: Record<string, unknown> | null,
): Record<string, unknown> {
  return {
    ...(existingClaims || {}),
    admin: true,
    role: 'super_admin',
  };
}

export function isValidDocId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
}

export function isValidEmailAddress(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length < 5 || trimmed.length > 160) return false;
  if (/[\r\n\0\s]/.test(trimmed)) return false;
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(trimmed);
}

export function stripHeaderControlChars(value: unknown, maxLen = 200): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\0]+/g, ' ').trim().slice(0, maxLen);
}

export function isValidReceiptPathForStudent(url: unknown, studentId: string): url is string {
  if (typeof url !== 'string' || !isValidDocId(studentId)) return false;
  if (url.length < 12 || url.length > 500 || url.includes('..')) return false;
  const storageRegex = new RegExp(`^storage:receipts/${studentId}/[a-zA-Z0-9_.\\-]+$`);
  const localRegex = new RegExp(`^/api/files/receipts/${studentId}_[a-zA-Z0-9_.\\-]+$`);
  return storageRegex.test(url) || localRegex.test(url);
}

export function detectReceiptFileSignature(
  buffer: Buffer,
): 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf' | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 5) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  // PDF: "%PDF-"
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }

  return null;
}

export function isValidPdfBuffer(buffer: Buffer): boolean {
  return detectReceiptFileSignature(buffer) === 'application/pdf';
}

export function validateExamSubmissionInputs(
  questionIds: unknown,
  selectedAnswers: unknown,
): { ok: true; questionIds: string[]; selectedAnswers: number[] } | { ok: false; error: string } {
  if (
    !Array.isArray(questionIds) ||
    !Array.isArray(selectedAnswers) ||
    questionIds.length === 0 ||
    questionIds.length > 200 ||
    questionIds.length !== selectedAnswers.length
  ) {
    return { ok: false, error: 'Valid questionIds and selectedAnswers arrays are required.' };
  }

  const normalizedIds: string[] = [];
  const seen = new Set<string>();
  for (const id of questionIds) {
    if (!isValidDocId(id)) {
      return { ok: false, error: 'Each questionId must be a valid identifier.' };
    }
    if (seen.has(id)) {
      return { ok: false, error: 'Duplicate question IDs are not permitted in an exam submission.' };
    }
    seen.add(id);
    normalizedIds.push(id);
  }

  const normalizedAnswers: number[] = [];
  for (const ans of selectedAnswers) {
    if (typeof ans !== 'number' || !Number.isInteger(ans) || ans < -1 || ans > 4) {
      return { ok: false, error: 'Selected answers must be integer option indices (-1 to 4).' };
    }
    normalizedAnswers.push(ans);
  }

  return { ok: true, questionIds: normalizedIds, selectedAnswers: normalizedAnswers };
}

export function resolveAuthoritativePassThreshold(params: {
  mockThresholdPercent?: unknown;
  deptThresholdPercent?: unknown;
}): number {
  const raw =
    typeof params.mockThresholdPercent === 'number' && Number.isFinite(params.mockThresholdPercent)
      ? params.mockThresholdPercent
      : typeof params.deptThresholdPercent === 'number' && Number.isFinite(params.deptThresholdPercent)
      ? params.deptThresholdPercent
      : 50;
  return Math.min(90, Math.max(40, Math.round(raw)));
}

export interface GeneratedQuestionCandidate {
  questionText: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  distractorRationales: string[];
  relatedConcepts: string[];
}

export function validateAiGeneratedQuestions(raw: unknown): GeneratedQuestionCandidate[] {
  if (!Array.isArray(raw)) {
    throw new Error('AI response was not an array of questions.');
  }
  const validated: GeneratedQuestionCandidate[] = [];
  for (const item of raw.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const questionText = typeof obj.questionText === 'string' ? obj.questionText.trim() : '';
    const options = Array.isArray(obj.options)
      ? obj.options.map((o) => String(o ?? '').trim()).filter(Boolean)
      : [];
    const correctIndex = Number(obj.correctIndex);
    const explanation = typeof obj.explanation === 'string' ? obj.explanation.trim() : '';
    const distractorRationales = Array.isArray(obj.distractorRationales)
      ? obj.distractorRationales.map((r) => String(r ?? '').trim()).slice(0, 5)
      : [];
    const relatedConcepts = Array.isArray(obj.relatedConcepts)
      ? obj.relatedConcepts.map((c) => String(c ?? '').trim()).filter(Boolean).slice(0, 10)
      : [];

    if (
      questionText.length < 8 ||
      options.length < 4 ||
      options.length > 5 ||
      !Number.isInteger(correctIndex) ||
      correctIndex < 0 ||
      correctIndex >= options.length ||
      explanation.length < 5
    ) {
      continue;
    }

    validated.push({
      questionText: questionText.slice(0, 2000),
      options: options.map((o) => o.slice(0, 500)),
      correctIndex,
      explanation: explanation.slice(0, 2500),
      distractorRationales,
      relatedConcepts,
    });
  }
  if (validated.length === 0) {
    throw new Error('AI generated questions failed structural validation.');
  }
  return validated;
}

export function computeNextStatusAfterSuspensionToggle(params: {
  action: 'suspend' | 'unsuspend';
  hasApprovedPaymentForDepartment: boolean;
}): 'suspended' | 'active' | 'none' {
  if (params.action === 'suspend') return 'suspended';
  return params.hasApprovedPaymentForDepartment ? 'active' : 'none';
}
