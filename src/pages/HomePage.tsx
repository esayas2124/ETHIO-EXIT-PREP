import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Lock,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  DEMO_SAMPLE_QUESTIONS,
  FAQ_ITEMS,
  SAMPLE_TESTIMONIALS,
} from '../data/ethiopiaCatalog';

export const HomePage: React.FC = () => {
  const { navigate, departments, user, setSelectedDepartmentFilter } = useApp();
  const [demoIdx, setDemoIdx] = useState(0);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [checked, setChecked] = useState(false);

  const currentDemo = DEMO_SAMPLE_QUESTIONS[demoIdx];

  const handleSelectDemo = (idx: number) => {
    setDemoIdx(idx);
    setSelectedChoice(null);
    setChecked(false);
  };

  const featuredDepts = departments.slice(0, 12);

  return (
    <div className="space-y-24 pb-12">
      {/* Hero Section */}
      <section className="pt-10 sm:pt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <div className="text-xs font-medium text-emerald-800 dark:text-emerald-400 tracking-wide">
                ETHIO EXIT PREP · Prepare Smart. Practice More. Pass with Confidence.
              </div>
              <h1 className="text-4xl sm:text-5xl lg:text-[3.35rem] font-display font-bold tracking-tight text-slate-900 dark:text-white leading-[1.1] [text-wrap:balance]">
                Your Success Starts with Smart Preparation.
              </h1>
              <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                A structured Ethiopian university exit examination preparation platform offering
                department-exclusive study notes, timed mock examinations, detailed answer
                explanations, and AI-guided revision for one clear fee of 300 ETB.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => navigate(user ? 'dashboard' : 'register')}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-600 dark:hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>{user ? 'Open Student Dashboard' : 'Register Now'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('departments')}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Explore Departments</span>
                </button>
              </div>

              <div className="text-xs text-slate-500 dark:text-slate-400 pt-1">
                300 ETB per department · Verified Telebirr & CBE payments · Strict department focus
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-72 sm:h-96 lg:h-full min-h-[360px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900">
                <img
                  src="/src/assets/images/hero_ethio_campus_1797231454254.jpg"
                  alt="Ethiopian university students preparing for national exit examinations in a sunlit campus library"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent" />
                <div className="absolute bottom-5 left-5 right-5 text-white">
                  <div className="text-xs text-emerald-300 font-medium mb-1">
                    National Exit Exam Readiness
                  </div>
                  <div className="text-sm sm:text-base font-medium leading-snug">
                    Structured course reviews, realistic countdown mocks, and instant rationales
                    tailored to your undergraduate department.
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 4-Column Metric Strip */}
          <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 gap-4 border-t border-b border-slate-200 dark:border-slate-800 py-6">
            <div>
              <div className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-white font-mono-tabular">
                300 ETB
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Single fee per subscribed department
              </div>
            </div>
            <div>
              <div className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-white font-mono-tabular">
                {departments.length}+
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Supported Ethiopian academic departments
              </div>
            </div>
            <div>
              <div className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-white font-mono-tabular">
                10
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Resource categories per curriculum
              </div>
            </div>
            <div>
              <div className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-white font-mono-tabular">
                100%
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Database-enforced department focus
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Visual Faculty Spotlights */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-2">
            <h2 className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-white">
              Built for Every Ethiopian University Faculty
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 max-w-2xl">
              Subscribe strictly to your own department so every note, mock exam, PDF download, and
              AI study session stays focused on your exit examination blueprint.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('departments')}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-800 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>View all {departments.length} departments</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
            <div className="aspect-[4/3] bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <img
                src="/src/assets/images/dept_business_economics_1797231454779.jpg"
                alt="Economics, Accounting, and Management study materials"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-6 space-y-2 flex-1">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Business & Economics · 5 Departments
              </div>
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                Economics, Accounting & Management
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                IFRS reporting, econometrics, macroeconomics, corporate finance, and strategic
                management problem sets.
              </p>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
            <div className="aspect-[4/3] bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <img
                src="/src/assets/images/dept_engineering_tech_1797231455275.jpg"
                alt="Computing and Engineering blueprint and algorithm desk"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-6 space-y-2 flex-1">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Engineering & Computing · 6 Departments
              </div>
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                Computing & Engineering Sciences
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Computer Science, Software Engineering, IT, Civil, Electrical, and Mechanical
                Engineering core competency drills.
              </p>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
            <div className="aspect-[4/3] bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <img
                src="/src/assets/images/dept_health_medicine_1797231457048.jpg"
                alt="Health Sciences, Nursing, and Pharmacy clinical preparation"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-6 space-y-2 flex-1">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Health, Law & Natural Sciences · 16+ Departments
              </div>
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                Health, Law & Applied Sciences
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Nursing, Public Health, Pharmacy, Law, Agriculture, Veterinary, and Natural Science
                case-based questions.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Examination Demonstration */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-10 space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-emerald-800 dark:text-emerald-400">
                Interactive Examination Demonstration · Original Practice Sample
              </div>
              <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
                Experience the Exit Exam Engine Live
              </h2>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
              {DEMO_SAMPLE_QUESTIONS.map((q, idx) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => handleSelectDemo(idx)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    demoIdx === idx
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {q.departmentName}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>{currentDemo.departmentName}</span>
              <span aria-hidden="true">·</span>
              <span>{currentDemo.subject}</span>
              <span aria-hidden="true">·</span>
              <span>{currentDemo.difficulty}</span>
              <span aria-hidden="true">·</span>
              <span>{currentDemo.sourceType}</span>
            </div>

            <p className="text-base sm:text-lg font-medium text-slate-900 dark:text-white leading-relaxed">
              {currentDemo.questionText}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {currentDemo.options.map((opt, i) => {
                const isSelected = selectedChoice === i;
                const isCorrect = i === currentDemo.correctIndex;
                let stateStyle =
                  'border-slate-200 dark:border-slate-700 hover:border-emerald-700 dark:hover:border-emerald-500';
                if (checked) {
                  if (isCorrect) {
                    stateStyle =
                      'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-100';
                  } else if (isSelected && !isCorrect) {
                    stateStyle =
                      'border-rose-500 bg-rose-50/70 dark:bg-rose-950/40 text-rose-950 dark:text-rose-100';
                  }
                } else if (isSelected) {
                  stateStyle =
                    'border-emerald-800 dark:border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/30';
                }

                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      if (!checked) setSelectedChoice(i);
                    }}
                    className={`flex items-start gap-3 p-4 text-left border rounded-lg transition-colors cursor-pointer ${stateStyle}`}
                  >
                    <span className="font-mono-tabular text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0 mt-0.5">
                      {String.fromCharCode(65 + i)}
                    </span>
                    <span className="text-sm leading-relaxed flex-1">{opt}</span>
                    {checked && isCorrect && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    )}
                    {checked && isSelected && !isCorrect && (
                      <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <button
                type="button"
                disabled={selectedChoice === null}
                onClick={() => setChecked(true)}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
              >
                Check Answer & Explanation
              </button>
              <button
                type="button"
                onClick={() => navigate('register')}
                className="text-sm font-medium text-emerald-800 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                Register to unlock full timed mocks in your department
              </button>
            </div>

            {checked && (
              <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  Detailed Rationale
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {currentDemo.explanation}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
                  {(currentDemo.distractorRationales || []).map((r, idx) => (
                    <div
                      key={idx}
                      className="text-xs text-slate-600 dark:text-slate-400 p-2.5 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800"
                    >
                      <span className="font-mono-tabular font-semibold mr-1.5">
                        {String.fromCharCode(65 + idx)}:
                      </span>
                      {r}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Core Features & 300 ETB Pricing Split */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        <div className="lg:col-span-7 space-y-6">
          <h2 className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-white">
            Everything Required to Pass Your Exit Examination
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            {[
              {
                icon: <BookOpen className="w-5 h-5 text-emerald-800 dark:text-emerald-400" />,
                title: '10 Organized Material Types',
                desc: 'Course reviews, chapter notes, previous exit guides, answer keys, key definitions, and downloadable PDFs.',
              },
              {
                icon: <ClipboardCheck className="w-5 h-5 text-emerald-800 dark:text-emerald-400" />,
                title: 'Timed Exam Simulation',
                desc: 'Countdown timer, randomized questions and choices, question flagging, auto-saved answers, and pass/fail analytics.',
              },
              {
                icon: <Sparkles className="w-5 h-5 text-emerald-800 dark:text-emerald-400" />,
                title: 'Department AI Study Tutor',
                desc: 'Ask subject questions, summarize notes, create revision schedules, and generate labeled practice questions.',
              },
              {
                icon: <Lock className="w-5 h-5 text-emerald-800 dark:text-emerald-400" />,
                title: 'Verified Department Access',
                desc: 'Strict server-side and database security rules ensure each student unlocks their subscribed department cleanly.',
              },
            ].map((feat) => (
              <div
                key={feat.title}
                className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2.5"
              >
                {feat.icon}
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  {feat.title}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  {feat.desc}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 bg-emerald-950 text-white rounded-xl p-8 space-y-6 border border-emerald-900">
          <div className="space-y-2">
            <div className="text-xs font-medium text-emerald-300">
              Official Student Subscription
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-4xl font-display font-bold font-mono-tabular">300 ETB</span>
              <span className="text-sm text-emerald-200">/ selected department</span>
            </div>
            <p className="text-sm text-emerald-100/90 leading-relaxed">
              Pay once via Telebirr, CBE Birr, or Commercial Bank of Ethiopia. After verification,
              your account unlocks full materials and timed mock exams for your department.
            </p>
          </div>

          <ul className="space-y-2.5 text-sm text-emerald-100">
            {[
              'Full department study library & PDF downloads',
              'Unlimited timed mock exams & practice modes',
              'Detailed answer rationales for every option',
              'Performance charts, study streak & weak-area review',
              'Department-scoped AI Study Assistant',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>

          <div className="pt-2 flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={() => navigate('register')}
              className="flex-1 py-2.5 px-4 text-sm font-semibold bg-white text-emerald-950 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
            >
              Create Account
            </button>
            <button
              type="button"
              onClick={() => navigate('pricing')}
              className="flex-1 py-2.5 px-4 text-sm font-semibold border border-emerald-700 text-white hover:bg-emerald-900 rounded-lg transition-colors cursor-pointer"
            >
              Payment Details
            </button>
          </div>
        </div>
      </section>

      {/* Supported Departments Grid */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            Supported Academic Departments
          </h2>
          <button
            type="button"
            onClick={() => navigate('departments')}
            className="text-sm font-semibold text-emerald-800 dark:text-emerald-400 hover:underline self-start sm:self-auto cursor-pointer"
          >
            Browse All {departments.length} Departments
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {featuredDepts.map((dept) => (
            <button
              key={dept.id}
              type="button"
              onClick={() => {
                setSelectedDepartmentFilter(dept.id);
                navigate('departments');
              }}
              className="p-4 text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-700 dark:hover:border-emerald-500 rounded-lg transition-colors cursor-pointer"
            >
              <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                {dept.code}
              </div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5 truncate">
                {dept.name}
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Sample Student Testimonials (Clearly Labeled) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="space-y-1">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Student Perspectives · Illustrative Candidate Showcase
          </div>
          <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            How Candidates Use ETHIO EXIT PREP
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {SAMPLE_TESTIMONIALS.map((t) => (
            <div
              key={t.name}
              className="p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col justify-between space-y-4"
            >
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                “{t.quote}”
              </p>
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  {t.name}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {t.role} · {t.university}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ Preview & Contact CTA */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-7 space-y-4">
          <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            Frequently Asked Questions
          </h2>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
            {FAQ_ITEMS.slice(0, 4).map((item) => (
              <div key={item.q} className="py-4 space-y-1.5">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{item.q}</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  {item.a}
                </p>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => navigate('faq')}
            className="text-sm font-semibold text-emerald-800 dark:text-emerald-400 hover:underline cursor-pointer"
          >
            Read all FAQs
          </button>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-7 space-y-4">
          <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">
            Need Help or Department Assistance?
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Have questions about university registration, payment verification, or adding study
            materials for your department? Reach our administrator directly.
          </p>
          <div className="text-sm space-y-1 text-slate-700 dark:text-slate-300">
            <div>
              <span className="text-slate-500 dark:text-slate-400">Administrator Email: </span>
              <span className="font-mono-tabular font-medium">ESAYASHAILU1221@GMAIL.COM</span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">Platform Tagline: </span>
              <span>Prepare Smart. Practice More. Pass with Confidence.</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate('contact')}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-600 rounded-lg transition-colors cursor-pointer"
          >
            Contact Support
          </button>
        </div>
      </section>
    </div>
  );
};
