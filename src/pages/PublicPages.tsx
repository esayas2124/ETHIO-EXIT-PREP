import React, { useState } from 'react';
import {
  CheckCircle2,
  Mail,
  Search,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { FAQ_ITEMS } from '../data/ethiopiaCatalog';
import { submitPublicContact } from '../services/apiClient';
import { createSupportRequest } from '../services/firestoreService';

export const AboutPage: React.FC = () => {
  const { navigate } = useApp();
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-10">
      <div className="space-y-3">
        <div className="text-xs font-medium text-emerald-800 dark:text-emerald-400">
          About ETHIO EXIT PREP
        </div>
        <h1 className="text-3xl sm:text-4xl font-display font-bold text-slate-900 dark:text-white">
          Prepare Smart. Practice More. Pass with Confidence.
        </h1>
        <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          ETHIO EXIT PREP is built specifically for Ethiopian undergraduate university students
          preparing for the Ministry of Education national exit examinations. Our mission is to
          replace fragmented PDFs and unverified answer sheets with structured, department-focused
          academic preparation.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            Academic Integrity & Transparency
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Every resource in our library clearly distinguishes between official previous exam
            materials, university-provided guides, independently authored practice items, and
            AI-generated model questions.
          </p>
        </div>
        <div className="p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            Strict Department Focus
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Students subscribe per academic department (300 ETB) so all study notes, timed mock
            exams, PDF downloads, and AI study assistance stay aligned with their degree program.
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={() => navigate('register')}
        className="px-6 py-3 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer"
      >
        Register Student Account
      </button>
    </div>
  );
};

export const HowItWorksPage: React.FC = () => {
  const { navigate } = useApp();
  const steps = [
    {
      num: '01',
      title: 'Create Your Student Account',
      desc: 'Register with your full name, email, phone number, Ethiopian university, college, academic department, and graduation year.',
    },
    {
      num: '02',
      title: 'Pay 300 ETB for Your Department',
      desc: 'View the official Telebirr, CBE Birr, or Commercial Bank of Ethiopia details on your Subscription page and transfer exactly 300 ETB.',
    },
    {
      num: '03',
      title: 'Submit Reference & Receipt',
      desc: 'Enter your transaction reference number and upload your payment confirmation screenshot. Your status records as PENDING and notifies the administrator.',
    },
    {
      num: '04',
      title: 'Administrator Verification & Activation',
      desc: 'Once verified, your account automatically activates for your subscribed department and sends you a confirmation email.',
    },
    {
      num: '05',
      title: 'Study, Simulate & Review',
      desc: 'Download authorized PDF notes, take timed mock exams, review detailed rationales for every choice, and track your readiness score.',
    },
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 space-y-10">
      <div className="space-y-2">
        <div className="text-xs font-medium text-emerald-800 dark:text-emerald-400">
          Student Journey
        </div>
        <h1 className="text-3xl sm:text-4xl font-display font-bold text-slate-900 dark:text-white">
          How ETHIO EXIT PREP Works
        </h1>
      </div>

      <div className="space-y-4">
        {steps.map((s) => (
          <div
            key={s.num}
            className="p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col sm:flex-row gap-4 sm:items-center"
          >
            <div className="text-2xl font-display font-bold font-mono-tabular text-emerald-800 dark:text-emerald-400 w-12 shrink-0">
              {s.num}
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">{s.title}</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{s.desc}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => navigate('register')}
          className="px-6 py-3 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer"
        >
          Get Started
        </button>
        <button
          type="button"
          onClick={() => navigate('pricing')}
          className="px-6 py-3 text-sm font-semibold border border-slate-300 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 cursor-pointer"
        >
          View Pricing
        </button>
      </div>
    </div>
  );
};

export const DepartmentsPage: React.FC = () => {
  const { departments, selectedDepartmentFilter, setSelectedDepartmentFilter, navigate, user } =
    useApp();
  const [search, setSearch] = useState('');
  const [facultyFilter, setFacultyFilter] = useState('All');

  const faculties = ['All', ...Array.from(new Set(departments.map((d) => d.faculty)))];

  const filtered = departments.filter((d) => {
    const matchesSearch =
      d.name.toLowerCase().includes(search.toLowerCase()) ||
      d.code.toLowerCase().includes(search.toLowerCase()) ||
      d.coreCourses.some((c) => c.toLowerCase().includes(search.toLowerCase()));
    const matchesFaculty = facultyFilter === 'All' || d.faculty === facultyFilter;
    const matchesSelected = !selectedDepartmentFilter || d.id === selectedDepartmentFilter;
    return matchesSearch && matchesFaculty && matchesSelected;
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="text-xs font-medium text-emerald-800 dark:text-emerald-400">
            Academic Catalog · 300 ETB Per Department
          </div>
          <h1 className="text-3xl font-display font-bold text-slate-900 dark:text-white">
            Ethiopian University Departments
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Every student subscription grants exclusive access to one chosen department. Select your
            department during registration.
          </p>
        </div>

        {selectedDepartmentFilter && (
          <button
            type="button"
            onClick={() => setSelectedDepartmentFilter(null)}
            className="text-xs font-semibold text-emerald-800 dark:text-emerald-400 hover:underline self-start md:self-auto cursor-pointer"
          >
            Clear selection filter
          </button>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search departments, codes (e.g. ECON, COSC), or courses..."
            className="w-full pl-10 pr-4 py-2.5 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
        </div>
        <select
          value={facultyFilter}
          onChange={(e) => setFacultyFilter(e.target.value)}
          className="px-3.5 py-2.5 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
        >
          {faculties.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filtered.map((dept) => (
          <div
            key={dept.id}
            className="p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col justify-between space-y-4"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono-tabular font-semibold">{dept.code}</span>
                <span>
                  Pass: {dept.passThreshold}% · {dept.examDurationMinutes} min
                </span>
              </div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{dept.name}</h2>
              <div className="text-xs text-slate-500 dark:text-slate-400">{dept.faculty}</div>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {dept.description}
              </p>
              <div className="pt-2">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Core Exit Courses:
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {dept.coreCourses.join(' · ')}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setSelectedDepartmentFilter(dept.id);
                navigate(user ? 'payments' : 'register');
              }}
              className="w-full py-2 px-4 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-600 rounded-lg transition-colors cursor-pointer"
            >
              {user ? 'View Subscription' : `Register for ${dept.name} (300 ETB)`}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

export const PricingPage: React.FC = () => {
  const { navigate, user } = useApp();
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-10">
      <div className="space-y-2">
        <div className="text-xs font-medium text-emerald-800 dark:text-emerald-400">
          Transparent Student Pricing
        </div>
        <h1 className="text-3xl sm:text-4xl font-display font-bold text-slate-900 dark:text-white">
          300 ETB — Complete Department Access
        </h1>
        <p className="text-base text-slate-600 dark:text-slate-400">
          One straightforward subscription unlocks every study material, timed mock exam, PDF
          download, and AI Study Tutor for your registered academic department.
        </p>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
          <div>
            <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
              Department Exit Exam Plan
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Telebirr, CBE Birr & Commercial Bank of Ethiopia supported
            </p>
          </div>
          <div className="text-3xl font-display font-bold font-mono-tabular text-emerald-800 dark:text-emerald-400">
            300 ETB
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-slate-700 dark:text-slate-300">
          {[
            'Department-exclusive study notes & chapter summaries',
            'Official previous exam guides & practice banks',
            'Timed mock exams with automatic grading',
            'Full answer keys & wrong-option rationales',
            'Authorized downloadable PDF study packets',
            'Department-scoped Gemini AI Study Assistant',
            'Performance charts, weak-question review & streak tracking',
            'Manual verification & email confirmation upon approval',
          ].map((item) => (
            <div key={item} className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{item}</span>
            </div>
          ))}
        </div>

        <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg text-sm text-slate-600 dark:text-slate-300 flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div>
            Official payment account numbers (Telebirr & Commercial Bank of Ethiopia) are
            displayed directly after signing in or registering your student account.
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => navigate(user ? 'payments' : 'register')}
            className="px-6 py-3 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer"
          >
            {user ? 'Proceed to Payment Instructions' : 'Register & Subscribe for 300 ETB'}
          </button>
          {!user && (
            <button
              type="button"
              onClick={() => navigate('login')}
              className="px-6 py-3 text-sm font-semibold border border-slate-300 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              Already Registered? Sign In
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const ContactPage: React.FC = () => {
  const { user, student, toast } = useApp();
  const [name, setName] = useState(student?.fullName || '');
  const [email, setEmail] = useState(student?.email || user?.email || '');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sentInfo, setSentInfo] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (user) {
        await createSupportRequest({
          studentId: user.uid,
          name: name || student?.fullName || 'Student',
          email: email || user.email || '',
          departmentName: student?.departmentName,
          subject,
          message,
        });
      }
      const res = await submitPublicContact({
        name,
        email,
        departmentName: student?.departmentName,
        subject,
        message,
      });
      setSentInfo(
        res.emailDelivery?.sent
          ? 'Your message has been delivered to our administrator (ESAYASHAILU1221@GMAIL.COM).'
          : 'Your support request has been recorded for administrator review.',
      );
      setSubject('');
      setMessage('');
      toast('Support request submitted', undefined, 'success');
    } catch (err) {
      toast('Submission error', err instanceof Error ? err.message : 'Unable to send', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 md:grid-cols-12 gap-8">
      <div className="md:col-span-5 space-y-4">
        <h1 className="text-3xl font-display font-bold text-slate-900 dark:text-white">
          Contact Us
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          Reach out for payment verification inquiries, department change assistance, or academic
          content feedback.
        </p>
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2 text-sm">
          <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
            <Mail className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <span>Administrator Email</span>
          </div>
          <div className="font-mono-tabular text-slate-600 dark:text-slate-300">
            ESAYASHAILU1221@GMAIL.COM
          </div>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="md:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
      >
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Send a Message</h2>
        {sentInfo && (
          <div className="p-3 text-sm bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800 rounded-lg">
            {sentInfo}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Full Name
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Email Address
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
            Subject
          </label>
          <input
            required
            minLength={3}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="e.g., Payment verification inquiry"
            className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
            Message
          </label>
          <textarea
            required
            minLength={5}
            rows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
          />
        </div>
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg disabled:opacity-50 cursor-pointer"
        >
          <Send className="w-4 h-4" />
          <span>{submitting ? 'Sending...' : 'Submit Message'}</span>
        </button>
      </form>
    </div>
  );
};

export const FaqPage: React.FC = () => (
  <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-8">
    <h1 className="text-3xl font-display font-bold text-slate-900 dark:text-white">
      Frequently Asked Questions
    </h1>
    <div className="space-y-4">
      {FAQ_ITEMS.map((item) => (
        <div
          key={item.q}
          className="p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2"
        >
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">{item.q}</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{item.a}</p>
        </div>
      ))}
    </div>
  </div>
);

export const PrivacyPage: React.FC = () => (
  <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-6">
    <h1 className="text-3xl font-display font-bold text-slate-900 dark:text-white">
      Privacy Policy
    </h1>
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
      <p>
        ETHIO EXIT PREP collects only the student registration information required to manage your
        academic profile, department enrollment, payment verification, and examination progress:
        full name, email address, phone number, university, college, department, and graduation year.
      </p>
      <p>
        Student profiles, payment receipts, and individual exam histories are isolated to the
        authenticated student and the authorized platform administrator (ESAYASHAILU1221@GMAIL.COM).
        Participation in department leaderboards is strictly opt-in.
      </p>
      <p>
        Payment references and uploaded receipts are retained for verification auditability and
        duplicate-submission prevention.
      </p>
    </div>
  </div>
);

export const TermsPage: React.FC = () => (
  <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-6">
    <h1 className="text-3xl font-display font-bold text-slate-900 dark:text-white">
      Terms and Conditions
    </h1>
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
      <p>
        <strong>1. Single-Department Subscription:</strong> Each 300 ETB subscription grants
        licensed single-student access strictly to one chosen academic department. Access to
        additional departments requires a separate approved 300 ETB subscription.
      </p>
      <p>
        <strong>2. Payment Verification:</strong> Subscriptions are activated only after manual
        verification of a valid 300 ETB transaction reference by the platform administrator.
        Submitting forged or duplicate transaction references results in account suspension.
      </p>
      <p>
        <strong>3. Academic Use:</strong> Downloaded PDFs and study notes are licensed solely for
        individual exam preparation and may not be redistributed commercially.
      </p>
    </div>
  </div>
);
