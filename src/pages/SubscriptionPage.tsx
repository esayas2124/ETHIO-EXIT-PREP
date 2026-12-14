import React, { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  FileText,
  Lock,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { PaymentMethod, PaymentRecord } from '../types';
import {
  loadStudentPayments,
  submitSubscriptionPayment,
} from '../services/firestoreService';
import {
  fetchAuthorizedBlobUrl,
  sendNotificationEmail,
  uploadPaymentReceipt,
} from '../services/apiClient';

export const SubscriptionPage: React.FC = () => {
  const { user, student, paymentConfig, toast, navigate } = useApp();
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [method, setMethod] = useState<PaymentMethod>('Telebirr');
  const [transactionRef, setTransactionRef] = useState('');
  const [payerName, setPayerName] = useState(student?.fullName || '');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (student && !payerName) {
      setPayerName(student.fullName);
    }
  }, [student, payerName]);

  const fetchHistory = async () => {
    if (!user) return;
    const list = await loadStudentPayments(user.uid);
    setPayments(list);
  };

  useEffect(() => {
    fetchHistory();
  }, [user]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  if (!user || !student) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-14">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
          <Lock className="w-8 h-8 text-emerald-800 dark:text-emerald-400 mx-auto" />
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            Registered Student Account Required
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Official payment accounts and subscription submission are available only to signed-in
            registered students.
          </p>
          <div className="flex justify-center gap-3">
            <button
              type="button"
              onClick={() => navigate('register')}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer"
            >
              Register Now
            </button>
            <button
              type="button"
              onClick={() => navigate('login')}
              className="px-5 py-2.5 text-sm font-semibold border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
            >
              Sign In
            </button>
          </div>
        </div>
      </div>
    );
  }

  const copyValue = (key: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
    toast('Copied', `${value} copied to clipboard.`, 'info');
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (student.subscriptionStatus === 'active' && student.subscribedDepartmentId === student.departmentId) {
      setError(`Your subscription for ${student.departmentName} is already active.`);
      return;
    }

    if (!receiptFile) {
      setError('Please upload your payment receipt screenshot or PDF before submitting.');
      return;
    }

    setSubmitting(true);
    try {
      const uploaded = await uploadPaymentReceipt(receiptFile);

      const record = await submitSubscriptionPayment({
        student,
        paymentMethod: method,
        transactionReference: transactionRef,
        payerName,
        receiptFileName: uploaded.fileName,
        receiptUrl: uploaded.receiptUrl,
      });

      try {
        await sendNotificationEmail('payment_submitted', {
          paymentId: record.id,
          studentName: student.fullName,
          studentEmail: student.email,
          studentCode: student.studentCode,
          university: student.university,
          departmentName: student.departmentName,
          paymentMethod: method,
          transactionReference: record.transactionReference,
          amountEtb: 300,
          status: 'PENDING VERIFICATION',
        });
      } catch {
        // Payment record already saved; email alert best-effort
      }

      setTransactionRef('');
      setReceiptFile(null);
      await fetchHistory();
      toast(
        'Payment submitted for verification',
        'Status is PENDING. Administrator has been notified.',
        'success',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleViewReceipt = async (url: string) => {
    try {
      const blobUrl = await fetchAuthorizedBlobUrl(url);
      setPreviewUrl(blobUrl);
    } catch (err) {
      toast('Unable to load receipt', err instanceof Error ? err.message : 'Access denied', 'error');
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      {/* MY SUBSCRIPTION Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">Subscribed / Target Department</div>
          <div className="text-base font-semibold text-slate-900 dark:text-white mt-1">
            {student.subscribedDepartmentName || student.departmentName}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">Subscription Fee</div>
          <div className="text-base font-semibold font-mono-tabular text-slate-900 dark:text-white mt-1">
            {paymentConfig.subscriptionFeeEtb} ETB
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">Payment Status</div>
          <div className="text-base font-semibold mt-1 capitalize text-slate-900 dark:text-white">
            {student.subscriptionStatus === 'active'
              ? 'Approved'
              : student.subscriptionStatus === 'pending'
              ? 'Pending Verification'
              : student.subscriptionStatus === 'rejected'
              ? 'Rejected — Resubmit'
              : 'Not Submitted'}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">Access Status</div>
          <div
            className={`text-base font-semibold mt-1 ${
              student.subscriptionStatus === 'active'
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {student.subscriptionStatus === 'active' ? 'Active' : 'Locked Until Verified'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Official Payment Instructions */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="space-y-1">
              <div className="text-xs font-medium text-emerald-800 dark:text-emerald-400">
                Official Payment Channels
              </div>
              <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">
                Pay Exactly {paymentConfig.subscriptionFeeEtb} ETB
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {paymentConfig.instructions}
              </p>
            </div>

            <div className="space-y-3 text-sm">
              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg">
                <div className="text-xs text-slate-500 dark:text-slate-400">Account Holder</div>
                <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                  {paymentConfig.accountHolder}
                </div>
              </div>

              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {paymentConfig.bankName}
                  </div>
                  <div className="font-mono-tabular font-bold text-slate-900 dark:text-white mt-0.5">
                    {paymentConfig.bankAccountNumber}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyValue('cbe', paymentConfig.bankAccountNumber)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {copiedKey === 'cbe' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'cbe' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Telebirr / CBE Birr Number
                  </div>
                  <div className="font-mono-tabular font-bold text-slate-900 dark:text-white mt-0.5">
                    {paymentConfig.telebirrNumber}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyValue('telebirr', paymentConfig.telebirrNumber)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {copiedKey === 'telebirr' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedKey === 'telebirr' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            <div className="flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400 pt-2">
              <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
              <span>
                Subscriptions are never activated automatically from screenshots alone. Every
                transaction reference is manually verified by our administrator.
              </span>
            </div>
          </div>
        </div>

        {/* Payment Verification Submission Form */}
        <div className="lg:col-span-7">
          <form
            onSubmit={handleSubmitPayment}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">
              Submit Payment Evidence for {student.departmentName}
            </h2>

            {error && (
              <div className="p-3 text-sm bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg text-rose-900 dark:text-rose-200">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Payment Method
                </label>
                <select
                  value={method}
                  onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="Telebirr">Telebirr</option>
                  <option value="CBE Birr">CBE Birr</option>
                  <option value="Commercial Bank of Ethiopia">Commercial Bank of Ethiopia</option>
                  <option value="Other Local Gateway">Other Local Gateway</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Amount (Fixed)
                </label>
                <input
                  readOnly
                  value="300 ETB"
                  className="w-full px-3.5 py-2 text-sm font-mono-tabular bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Transaction Reference Number
                </label>
                <input
                  required
                  minLength={4}
                  value={transactionRef}
                  onChange={(e) => setTransactionRef(e.target.value)}
                  placeholder="e.g., FT26347ABC91"
                  className="w-full px-3.5 py-2 text-sm font-mono-tabular bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Sender / Payer Name
                </label>
                <input
                  required
                  minLength={2}
                  value={payerName}
                  onChange={(e) => setPayerName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Upload Payment Receipt Screenshot or PDF (Required)
              </label>
              <label className="flex items-center justify-center gap-2 p-4 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 text-sm text-slate-600 dark:text-slate-300">
                <Upload className="w-4 h-4" />
                <span>
                  {receiptFile
                    ? `${receiptFile.name} (${(receiptFile.size / 1024).toFixed(0)} KB)`
                    : 'Choose PNG, JPG, WEBP, or PDF receipt (max 5 MB)'}
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  className="hidden"
                  onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Submitting Payment...' : 'Submit 300 ETB Payment for Verification'}
            </button>
          </form>
        </div>
      </div>

      {/* Payment History Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Payment History</h2>
        {payments.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No payment submissions recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 pr-4">Department</th>
                  <th className="py-2.5 pr-4">Method</th>
                  <th className="py-2.5 pr-4">Reference</th>
                  <th className="py-2.5 pr-4">Amount</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 pr-4">Receipt</th>
                  <th className="py-2.5">Reviewer Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 pr-4 font-medium">{p.departmentName}</td>
                    <td className="py-3 pr-4">{p.paymentMethod}</td>
                    <td className="py-3 pr-4 font-mono-tabular">{p.transactionReference}</td>
                    <td className="py-3 pr-4 font-mono-tabular">{p.amountEtb} ETB</td>
                    <td className="py-3 pr-4">
                      <span className="inline-flex items-center gap-1.5 font-medium capitalize">
                        {p.status === 'approved' && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                        {p.status === 'pending' && <Clock className="w-3.5 h-3.5 text-amber-600" />}
                        {p.status === 'rejected' && <XCircle className="w-3.5 h-3.5 text-rose-600" />}
                        {p.status}
                      </span>
                    </td>
                    <td className="py-3 pr-4">
                      {p.receiptUrl ? (
                        <button
                          type="button"
                          onClick={() => handleViewReceipt(p.receiptUrl!)}
                          className="inline-flex items-center gap-1 text-xs text-emerald-800 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>View</span>
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 text-xs text-slate-500 dark:text-slate-400">
                      {p.adminNote || 'Awaiting verification'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {previewUrl && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl max-w-2xl w-full p-4 space-y-3 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">Uploaded Payment Receipt</span>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewUrl);
                  setPreviewUrl(null);
                }}
                className="text-xs font-medium px-3 py-1.5 rounded bg-slate-100 dark:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>
            <iframe src={previewUrl} title="Payment Receipt" className="w-full h-[65vh] rounded border border-slate-200 dark:border-slate-800" />
          </div>
        </div>
      )}
    </div>
  );
};
