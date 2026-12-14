import { isValidEmailAddress, stripHeaderControlChars } from './securityHelpers.ts';

export type EmailEventType =
  | 'student_registered'
  | 'email_verified'
  | 'subscription_requested'
  | 'payment_submitted'
  | 'payment_approved'
  | 'payment_rejected'
  | 'password_reset'
  | 'support_request'
  | 'support_reply'
  | 'department_change_request'
  | 'account_status_changed'
  | 'admin_test';

export interface EmailContext {
  studentName?: string;
  studentEmail?: string;
  studentCode?: string;
  university?: string;
  departmentName?: string;
  paymentMethod?: string;
  transactionReference?: string;
  amountEtb?: number;
  status?: string;
  reason?: string;
  subject?: string;
  message?: string;
  requestedDepartmentName?: string;
  paymentId?: string;
  requestId?: string;
  studentId?: string;
}

export interface EmailDeliveryResult {
  sent: boolean;
  configured: boolean;
  provider: 'resend' | 'none';
  adminNotified: boolean;
  studentNotified: boolean;
  error?: string;
}

const DEFAULT_ADMIN_EMAIL = 'esayashailu1221@gmail.com';
const DEFAULT_EMAIL_FROM = 'ETHIO EXIT PREP <onboarding@resend.dev>';

export function getAdminEmail(): string {
  const candidate = stripHeaderControlChars(process.env.ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL, 160);
  return isValidEmailAddress(candidate) ? candidate : DEFAULT_ADMIN_EMAIL;
}

export function getEmailFrom(): string {
  return stripHeaderControlChars(process.env.EMAIL_FROM || DEFAULT_EMAIL_FROM, 200) || DEFAULT_EMAIL_FROM;
}

function getResendApiKey(): string | null {
  const key = process.env.RESEND_API_KEY?.trim();
  return key && key.length > 0 ? key : null;
}

export function getEmailServiceStatus(): {
  configured: boolean;
  provider: 'resend' | 'none';
  adminEmail: string;
  emailFrom: string;
} {
  const configured = Boolean(getResendApiKey());
  return {
    configured,
    provider: configured ? 'resend' : 'none',
    adminEmail: getAdminEmail(),
    emailFrom: getEmailFrom(),
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function buildHtmlFrame(title: string, bodyRows: string, footerNote: string): string {
  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#f4f6f8; padding:32px 16px; color:#0f172a;">
      <div style="max-width:600px; margin:0 auto; background:#ffffff; border:1px solid #e2e8f0; border-radius:10px; overflow:hidden;">
        <div style="background:#0f2922; color:#ffffff; padding:24px 28px;">
          <div style="font-size:12px; letter-spacing:0.08em; text-transform:uppercase; color:#a7f3d0; margin-bottom:6px;">ETHIO EXIT PREP</div>
          <h1 style="margin:0; font-size:20px; font-weight:600;">${escapeHtml(title)}</h1>
        </div>
        <div style="padding:28px;">
          ${bodyRows}
        </div>
        <div style="background:#f8fafc; border-top:1px solid #e2e8f0; padding:16px 28px; font-size:12px; color:#64748b;">
          ${escapeHtml(footerNote)}
        </div>
      </div>
    </div>
  `;
}

function detailTable(rows: Array<[string, string | undefined]>): string {
  const valid = rows.filter(([, val]) => val && val.trim().length > 0);
  if (valid.length === 0) return '';
  return `
    <table style="width:100%; border-collapse:collapse; margin:16px 0; font-size:14px;">
      ${valid
        .map(
          ([label, val]) => `
        <tr>
          <td style="padding:8px 0; border-bottom:1px solid #e2e8f0; color:#64748b; width:40%;">${escapeHtml(label)}</td>
          <td style="padding:8px 0; border-bottom:1px solid #e2e8f0; color:#0f172a; font-weight:600;">${escapeHtml(val || '')}</td>
        </tr>
      `,
        )
        .join('')}
    </table>
  `;
}

async function sendViaResend(
  to: string,
  subject: string,
  html: string,
  text: string,
  replyTo?: string,
): Promise<void> {
  const apiKey = getResendApiKey();
  if (!apiKey) {
    throw new Error('RESEND_API_KEY is not configured.');
  }
  const cleanTo = stripHeaderControlChars(to, 160);
  if (!isValidEmailAddress(cleanTo)) {
    throw new Error('Invalid destination email address.');
  }

  const from = getEmailFrom();
  const payload: Record<string, unknown> = {
    from,
    to: [cleanTo],
    subject: stripHeaderControlChars(subject, 200),
    html,
    text,
  };
  const cleanReplyTo = replyTo ? stripHeaderControlChars(replyTo, 160) : '';
  if (cleanReplyTo && isValidEmailAddress(cleanReplyTo)) {
    payload.reply_to = cleanReplyTo;
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    await res.text().catch(() => '');
    throw new Error(`Resend email service returned status ${res.status}.`);
  }
}

export async function dispatchEventEmails(
  eventType: EmailEventType,
  ctx: EmailContext,
): Promise<EmailDeliveryResult> {
  const status = getEmailServiceStatus();
  const adminEmail = status.adminEmail;

  if (!status.configured) {
    return {
      sent: false,
      configured: false,
      provider: 'none',
      adminNotified: false,
      studentNotified: false,
      error: 'Resend email service is not configured on this server.',
    };
  }

  const rawStudentEmail = stripHeaderControlChars(ctx.studentEmail, 160);
  const studentEmail = isValidEmailAddress(rawStudentEmail) ? rawStudentEmail : undefined;
  const studentName = stripHeaderControlChars(ctx.studentName, 120) || 'Student';
  const department = stripHeaderControlChars(ctx.departmentName, 120) || 'Selected Department';
  const statusLabel = stripHeaderControlChars(ctx.status, 60) || 'Updated';
  const cleanSubject = stripHeaderControlChars(ctx.subject, 160);
  const cleanReason = stripHeaderControlChars(ctx.reason, 400);
  const cleanRef = stripHeaderControlChars(ctx.transactionReference, 80);

  let adminPayload: { subject: string; html: string; text: string; replyTo?: string } | null = null;
  let studentPayload: { subject: string; html: string; text: string } | null = null;

  const commonRows: Array<[string, string | undefined]> = [
    ['Student Name', studentName],
    ['Student Email', studentEmail],
    ['Student ID', stripHeaderControlChars(ctx.studentCode, 32) || undefined],
    ['University', stripHeaderControlChars(ctx.university, 140) || undefined],
    ['Department', department],
    ['Payment Method', stripHeaderControlChars(ctx.paymentMethod, 64) || undefined],
    ['Transaction Ref', cleanRef || undefined],
    ['Amount', ctx.amountEtb ? `${ctx.amountEtb} ETB` : undefined],
    ['Account / Payment Status', statusLabel],
  ];

  switch (eventType) {
    case 'student_registered':
      adminPayload = {
        subject: `[ETHIO EXIT PREP] New Student Registration — ${studentName} (${department})`,
        html: buildHtmlFrame(
          'New Student Registered',
          `<p style="margin:0 0 12px;">A new student has created an account on ETHIO EXIT PREP.</p>${detailTable(commonRows)}`,
          `Admin notification sent automatically to ${adminEmail}.`,
        ),
        text: `New student registered: ${studentName} (${studentEmail || ''}), Department: ${department}, Status: ${statusLabel}.`,
        replyTo: studentEmail,
      };
      if (studentEmail) {
        studentPayload = {
          subject: 'Welcome to ETHIO EXIT PREP — Registration Confirmed',
          html: buildHtmlFrame(
            'Registration Confirmed',
            `<p style="margin:0 0 12px;">Dear ${escapeHtml(studentName)},</p><p style="margin:0 0 12px;">Your ETHIO EXIT PREP student account has been created. Please verify your email address and submit your 300 ETB subscription for <strong>${escapeHtml(department)}</strong> to unlock full materials and mock examinations.</p>${detailTable(commonRows)}`,
            'Prepare Smart. Practice More. Pass with Confidence.',
          ),
          text: `Welcome ${studentName}! Your registration for ${department} is confirmed. Please verify your email and complete your 300 ETB subscription.`,
        };
      }
      break;

    case 'email_verified':
      if (studentEmail) {
        studentPayload = {
          subject: 'ETHIO EXIT PREP — Email Address Verified',
          html: buildHtmlFrame(
            'Email Verified Successfully',
            `<p style="margin:0 0 12px;">Dear ${escapeHtml(studentName)},</p><p style="margin:0 0 12px;">Your email address has been verified. You may now submit your 300 ETB department subscription payment.</p>${detailTable(commonRows)}`,
            'ETHIO EXIT PREP Academic Platform',
          ),
          text: `Dear ${studentName}, your email address is verified.`,
        };
      }
      break;

    case 'subscription_requested':
    case 'payment_submitted':
      adminPayload = {
        subject: `[ETHIO EXIT PREP] 300 ETB Payment Verification Needed — ${studentName} (${cleanRef || 'Pending Ref'})`,
        html: buildHtmlFrame(
          'New 300 ETB Subscription Payment Submitted',
          `<p style="margin:0 0 12px;">A student has submitted payment evidence requiring your manual verification in the Administrator Dashboard.</p>${detailTable(commonRows)}`,
          'Log in to the ETHIO EXIT PREP Administrator Dashboard to approve or reject this payment.',
        ),
        text: `Payment submitted by ${studentName} (${studentEmail || ''}) for ${department}. Method: ${ctx.paymentMethod || ''}, Ref: ${cleanRef}, Amount: 300 ETB.`,
        replyTo: studentEmail,
      };
      if (studentEmail) {
        studentPayload = {
          subject: 'ETHIO EXIT PREP — Subscription Payment Received (Pending Verification)',
          html: buildHtmlFrame(
            'Payment Submitted — Verification Pending',
            `<p style="margin:0 0 12px;">Dear ${escapeHtml(studentName)},</p><p style="margin:0 0 12px;">We have received your 300 ETB subscription payment details for <strong>${escapeHtml(department)}</strong>. Your payment is currently <strong>PENDING</strong> manual review by our administrator.</p>${detailTable(commonRows)}`,
            'You will receive an activation email as soon as your payment is verified.',
          ),
          text: `Dear ${studentName}, your 300 ETB payment (Ref: ${cleanRef}) for ${department} is PENDING verification.`,
        };
      }
      break;

    case 'payment_approved':
      adminPayload = {
        subject: `[ETHIO EXIT PREP] Payment Approved — ${studentName} (${department})`,
        html: buildHtmlFrame(
          'Payment Approved & Subscription Activated',
          `<p style="margin:0 0 12px;">The following 300 ETB department subscription has been approved and activated.</p>${detailTable(commonRows)}`,
          'Confirmation copy for administrator records.',
        ),
        text: `Payment approved for ${studentName} (${studentEmail || ''}). Department ${department} is now ACTIVE.`,
      };
      if (studentEmail) {
        studentPayload = {
          subject: `ETHIO EXIT PREP — Payment Approved! ${department} Access is Now Active`,
          html: buildHtmlFrame(
            'Your Subscription is Now Active',
            `<p style="margin:0 0 12px;">Dear ${escapeHtml(studentName)},</p><p style="margin:0 0 12px;">Great news! Your 300 ETB payment has been verified and approved. Your account is now <strong>ACTIVE</strong> for the <strong>${escapeHtml(department)}</strong> department.</p><p style="margin:0 0 12px;">You now have full access to ${escapeHtml(department)} study notes, previous exit exam questions, timed mock exams, PDF downloads, and the AI Study Assistant.</p>${detailTable(commonRows)}`,
            'Prepare Smart. Practice More. Pass with Confidence.',
          ),
          text: `Congratulations ${studentName}! Your 300 ETB payment (Ref: ${cleanRef}) is approved and your ${department} access is now ACTIVE.`,
        };
      }
      break;

    case 'payment_rejected':
      adminPayload = {
        subject: `[ETHIO EXIT PREP] Payment Rejected — ${studentName} (${cleanRef})`,
        html: buildHtmlFrame(
          'Payment Verification Rejected',
          `<p style="margin:0 0 12px;">A payment submission was marked as rejected.</p>${detailTable([...commonRows, ['Rejection Note', cleanReason]])}`,
          'Administrator audit record.',
        ),
        text: `Payment rejected for ${studentName} (${studentEmail || ''}). Reason: ${cleanReason || 'Verification mismatch'}.`,
      };
      if (studentEmail) {
        studentPayload = {
          subject: 'ETHIO EXIT PREP — Payment Verification Update',
          html: buildHtmlFrame(
            'Payment Verification Requires Attention',
            `<p style="margin:0 0 12px;">Dear ${escapeHtml(studentName)},</p><p style="margin:0 0 12px;">Unfortunately, we could not verify your recent payment submission for <strong>${escapeHtml(department)}</strong>.</p><p style="margin:0 0 12px;"><strong>Reason:</strong> ${escapeHtml(cleanReason || 'Transaction reference or receipt details could not be matched.')}</p><p style="margin:0 0 12px;">Please review your transaction receipt and resubmit on the Subscription page.</p>${detailTable(commonRows)}`,
            `If you need assistance, contact ${adminEmail}.`,
          ),
          text: `Dear ${studentName}, your payment (Ref: ${cleanRef}) was rejected. Reason: ${cleanReason || 'Could not be verified'}.`,
        };
      }
      break;

    case 'password_reset':
      if (studentEmail) {
        studentPayload = {
          subject: 'ETHIO EXIT PREP — Password Reset Requested',
          html: buildHtmlFrame(
            'Password Reset Notification',
            `<p style="margin:0 0 12px;">A password reset request was initiated for <strong>${escapeHtml(studentEmail)}</strong>. Follow the reset link sent by our authentication provider to set a new password.</p>`,
            'If you did not request this, please contact support immediately.',
          ),
          text: `A password reset link was requested for ${studentEmail}.`,
        };
      }
      break;

    case 'support_request':
      adminPayload = {
        subject: `[ETHIO EXIT PREP] Support Request: ${cleanSubject || 'Student Inquiry'}`,
        html: buildHtmlFrame(
          'New Student Support Request',
          `<p style="margin:0 0 12px;">${escapeHtml(ctx.message || '')}</p>${detailTable([...commonRows, ['Subject', cleanSubject]])}`,
          'Respond via the ETHIO EXIT PREP Administrator Dashboard.',
        ),
        text: `Support request from ${studentName} (${studentEmail || ''}): ${cleanSubject} — ${ctx.message || ''}`,
        replyTo: studentEmail,
      };
      break;

    case 'support_reply':
      if (studentEmail) {
        studentPayload = {
          subject: `ETHIO EXIT PREP — Update on Your Support Request: ${cleanSubject}`,
          html: buildHtmlFrame(
            'Support Request Response',
            `<p style="margin:0 0 12px;">Dear ${escapeHtml(studentName)},</p><p style="margin:0 0 12px;">Our administrator has responded to your inquiry:</p><div style="background:#f8fafc; padding:14px; border:1px solid #e2e8f0; border-radius:6px; margin-bottom:16px;">${escapeHtml(ctx.message || '')}</div>${detailTable(commonRows)}`,
            'ETHIO EXIT PREP Support',
          ),
          text: `Support response: ${ctx.message || ''}`,
        };
      }
      break;

    case 'department_change_request':
      adminPayload = {
        subject: `[ETHIO EXIT PREP] Account Attention: Department Change Request — ${studentName}`,
        html: buildHtmlFrame(
          'Department Switch Request Requires Review',
          `<p style="margin:0 0 12px;">A student requested to change their academic department.</p>${detailTable([...commonRows, ['Requested New Department', stripHeaderControlChars(ctx.requestedDepartmentName, 120)], ['Reason', cleanReason]])}`,
          'Review this request in the Administrator Dashboard.',
        ),
        text: `Department change request from ${studentName} (${studentEmail || ''}) from ${department} to ${ctx.requestedDepartmentName || ''}. Reason: ${cleanReason}`,
        replyTo: studentEmail,
      };
      break;

    case 'account_status_changed':
      adminPayload = {
        subject: `[ETHIO EXIT PREP] Account Status Updated — ${studentName} (${statusLabel})`,
        html: buildHtmlFrame(
          'Student Account Status Updated',
          `<p style="margin:0 0 12px;">Student account status was updated by administrator.</p>${detailTable([...commonRows, ['Note', cleanReason]])}`,
          'ETHIO EXIT PREP Audit Log',
        ),
        text: `Account status for ${studentName} (${studentEmail || ''}) updated to ${statusLabel}.`,
      };
      if (studentEmail) {
        studentPayload = {
          subject: `ETHIO EXIT PREP — Account Status Update (${statusLabel})`,
          html: buildHtmlFrame(
            'Account Status Updated',
            `<p style="margin:0 0 12px;">Dear ${escapeHtml(studentName)},</p><p style="margin:0 0 12px;">Your ETHIO EXIT PREP account status has been updated to <strong>${escapeHtml(statusLabel)}</strong>.</p>${detailTable(commonRows)}`,
            'ETHIO EXIT PREP',
          ),
          text: `Dear ${studentName}, your account status is now ${statusLabel}.`,
        };
      }
      break;

    case 'admin_test':
      adminPayload = {
        subject: '[ETHIO EXIT PREP] Resend Email Notification System Verified',
        html: buildHtmlFrame(
          'Resend Email Integration Verified',
          `<p style="margin:0 0 12px;">Your ETHIO EXIT PREP backend Resend integration is live and delivering notifications from <strong>${escapeHtml(status.emailFrom)}</strong> to <strong>${escapeHtml(adminEmail)}</strong>.</p>`,
          'Sent from ETHIO EXIT PREP Administrator Console.',
        ),
        text: `ETHIO EXIT PREP Resend email integration verified from ${status.emailFrom} to ${adminEmail}.`,
      };
      break;
  }

  let adminNotified = false;
  let studentNotified = false;

  try {
    if (adminPayload) {
      await sendViaResend(
        adminEmail,
        adminPayload.subject,
        adminPayload.html,
        adminPayload.text,
        adminPayload.replyTo,
      );
      adminNotified = true;
    }
    if (studentPayload && studentEmail) {
      await sendViaResend(
        studentEmail,
        studentPayload.subject,
        studentPayload.html,
        studentPayload.text,
      );
      studentNotified = true;
    }
    return {
      sent: adminNotified || studentNotified,
      configured: true,
      provider: 'resend',
      adminNotified,
      studentNotified,
    };
  } catch (err) {
    return {
      sent: false,
      configured: true,
      provider: 'resend',
      adminNotified,
      studentNotified,
      error: err instanceof Error ? err.message : 'Email delivery failed.',
    };
  }
}
