import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Briefcase,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  FileUp,
  GraduationCap,
  Loader2,
  Mail,
  MapPin,
  Plus,
  Share2,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import {
  buildJobShareUrls,
  EMPLOYMENT_TYPE_LABELS,
  MAX_CV_BYTES,
} from '../shared/careers';
import { getCareerJobPath } from '../shared/publicRoutes';
import type {
  JobEducationEntry,
  JobEmploymentType,
  JobExperienceEntry,
} from '../shared/types';
import { EmptyState } from './UiPrimitives';

interface PublicJobItem {
  id: number;
  branchId: number | null;
  branchName: string;
  slug: string;
  title: string;
  department: string;
  location: string;
  employmentType: JobEmploymentType;
  salaryRange: string;
  description: string;
  requirements: string;
  lastDate: string;
  status: string;
  isOpen: boolean;
  createdAt: string;
}

const EMPTY_EDU: JobEducationEntry = {
  degree: '',
  institution: '',
  passingYear: '',
  grade: '',
};

const EMPTY_EXP: JobExperienceEntry = {
  company: '',
  role: '',
  duration: '',
  summary: '',
};

export const CareersPublicSection: React.FC<{
  companyName: string;
  initialJobSlug?: string | null;
  onSelectJobSlug?: (slug: string | null) => void;
}> = ({ companyName, initialJobSlug, onSelectJobSlug }) => {
  const [jobs, setJobs] = useState<PublicJobItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeSlug, setActiveSlug] = useState<string | null>(initialJobSlug ?? null);
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  // Application form state
  const [showApply, setShowApply] = useState(Boolean(initialJobSlug));
  const [fullName, setFullName] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [cnic, setCnic] = useState('');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [expectedSalary, setExpectedSalary] = useState('');
  const [coverLetter, setCoverLetter] = useState('');
  const [education, setEducation] = useState<JobEducationEntry[]>([{ ...EMPTY_EDU }]);
  const [experience, setExperience] = useState<JobExperienceEntry[]>([{ ...EMPTY_EXP }]);
  const [cvFileName, setCvFileName] = useState('');
  const [cvMimeType, setCvMimeType] = useState('');
  const [cvDataUrl, setCvDataUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  useEffect(() => {
    setActiveSlug(initialJobSlug ?? null);
    if (initialJobSlug) setShowApply(true);
  }, [initialJobSlug]);

  const fetchJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ jobs: PublicJobItem[] }>('/api/public/jobs');
      setJobs(Array.isArray(res.jobs) ? res.jobs : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load open positions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchJobs();
  }, [fetchJobs]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    jobs.forEach((j) => {
      if (j.department) set.add(j.department);
    });
    return ['all', ...Array.from(set).sort()];
  }, [jobs]);

  const filteredJobs = useMemo(
    () =>
      departmentFilter === 'all'
        ? jobs
        : jobs.filter((j) => j.department === departmentFilter),
    [jobs, departmentFilter]
  );

  const selectedJob = useMemo(
    () =>
      activeSlug
        ? jobs.find((j) => j.slug.toLowerCase() === activeSlug.toLowerCase()) ?? null
        : null,
    [jobs, activeSlug]
  );

  const selectJob = (slug: string | null) => {
    setActiveSlug(slug);
    setShowApply(Boolean(slug));
    setSubmitError(null);
    setSubmitSuccess(null);
    if (onSelectJobSlug) {
      onSelectJobSlug(slug);
    } else if (typeof window !== 'undefined') {
      const nextPath = slug ? getCareerJobPath(slug) : '/careers';
      window.history.pushState({}, '', nextPath);
    }
  };

  const buildAbsoluteJobUrl = (slug: string) => {
    if (typeof window === 'undefined') return getCareerJobPath(slug);
    return `${window.location.origin}${getCareerJobPath(slug)}`;
  };

  const handleCopyLink = async (slug: string) => {
    try {
      await navigator.clipboard.writeText(buildAbsoluteJobUrl(slug));
      setCopiedSlug(slug);
      window.setTimeout(() => setCopiedSlug(null), 2200);
    } catch {
      setCopiedSlug(null);
    }
  };

  const handleCvSelected = (file: File | null) => {
    setSubmitError(null);
    if (!file) {
      setCvFileName('');
      setCvMimeType('');
      setCvDataUrl('');
      return;
    }
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!['pdf', 'doc', 'docx', 'png', 'jpg', 'jpeg'].includes(ext)) {
      setSubmitError('Please upload a PDF, DOC, DOCX, PNG, or JPG file.');
      return;
    }
    if (file.size > MAX_CV_BYTES) {
      setSubmitError('CV file size must be 2.5 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      setCvFileName(file.name);
      setCvMimeType(file.type || 'application/pdf');
      setCvDataUrl(result);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedJob) return;
    setSubmitError(null);
    setSubmitSuccess(null);
    if (!cvDataUrl) {
      setSubmitError('Please attach your CV file before submitting.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ ok: boolean; message: string; applicationId: number }>(
        `/api/public/jobs/${encodeURIComponent(selectedJob.slug)}/apply`,
        {
          method: 'POST',
          body: JSON.stringify({
            fullName,
            fatherName,
            email,
            phone,
            cnic,
            city,
            address,
            expectedSalary,
            coverLetter,
            education: education.filter((ed) => ed.degree.trim() || ed.institution.trim()),
            experience: experience.filter((ex) => ex.company.trim() || ex.role.trim()),
            cvFileName,
            cvMimeType,
            cvDataUrl,
          }),
        }
      );
      setSubmitSuccess(
        res.message || `Application #${res.applicationId} submitted successfully.`
      );
      setFullName('');
      setFatherName('');
      setEmail('');
      setPhone('');
      setCnic('');
      setCity('');
      setAddress('');
      setExpectedSalary('');
      setCoverLetter('');
      setEducation([{ ...EMPTY_EDU }]);
      setExperience([{ ...EMPTY_EXP }]);
      setCvFileName('');
      setCvMimeType('');
      setCvDataUrl('');
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Failed to submit application. Please check all fields.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const renderShareBar = (job: PublicJobItem) => {
    const jobUrl = buildAbsoluteJobUrl(job.slug);
    const share = buildJobShareUrls(jobUrl, job.title, companyName);
    return (
      <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 mr-1">
          <Share2 className="w-3.5 h-3.5" /> Share:
        </span>
        <button
          type="button"
          onClick={() => void handleCopyLink(job.slug)}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border border-slate-200 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer"
        >
          {copiedSlug === job.slug ? (
            <>
              <Check className="w-3 h-3 text-emerald-600" /> Copied Link
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" /> Copy Link
            </>
          )}
        </button>
        <a
          href={share.whatsapp}
          target="_blank"
          rel="noopener noreferrer"
          className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100"
        >
          WhatsApp
        </a>
        <a
          href={share.facebook}
          target="_blank"
          rel="noopener noreferrer"
          className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-blue-50 border border-blue-200 text-blue-800 hover:bg-blue-100"
        >
          Facebook
        </a>
        <a
          href={share.linkedin}
          target="_blank"
          rel="noopener noreferrer"
          className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-slate-100 border border-slate-200 text-slate-800 hover:bg-slate-200"
        >
          LinkedIn
        </a>
        <a
          href={share.twitter}
          target="_blank"
          rel="noopener noreferrer"
          className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800"
        >
          X
        </a>
        <a
          href={share.email}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
        >
          <Mail className="w-3 h-3" /> Email
        </a>
      </div>
    );
  };

  if (loading) {
    return (
      <section className="mx-auto max-w-5xl px-6 py-16 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading open career positions...
      </section>
    );
  }

  if (error) {
    return (
      <section className="mx-auto max-w-5xl px-6 py-12">
        <div className="p-4 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-800">
          {error}
        </div>
      </section>
    );
  }

  if (selectedJob) {
    return (
      <section className="mx-auto max-w-4xl px-4 sm:px-6 py-10 space-y-6">
        <button
          type="button"
          onClick={() => selectJob(null)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-950 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to All Open Positions
        </button>

        <article className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                  {selectedJob.department}
                </span>
                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 font-semibold">
                  {EMPLOYMENT_TYPE_LABELS[selectedJob.employmentType] || selectedJob.employmentType}
                </span>
                <span
                  className={`px-2 py-0.5 rounded border font-semibold ${
                    selectedJob.isOpen
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}
                >
                  {selectedJob.isOpen ? 'Accepting Applications' : 'Deadline Passed'}
                </span>
              </div>
              <h2 className="font-display text-2xl font-bold text-slate-950">
                {selectedJob.title}
              </h2>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" /> {selectedJob.location}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Building2 className="w-3.5 h-3.5 text-slate-400" /> {selectedJob.branchName}
                </span>
                <span className="inline-flex items-center gap-1 font-mono">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" /> Last Date: {selectedJob.lastDate}
                </span>
                {selectedJob.salaryRange && (
                  <span className="font-semibold text-slate-900">{selectedJob.salaryRange}</span>
                )}
              </div>
            </div>
            {selectedJob.isOpen && (
              <button
                type="button"
                onClick={() => setShowApply(true)}
                className="px-5 py-2.5 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg cursor-pointer whitespace-nowrap"
              >
                Apply Now
              </button>
            )}
          </div>

          <div className="space-y-4 pt-3 border-t border-slate-100 text-sm text-slate-700 leading-relaxed">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900 mb-1.5">
                Job Description
              </h3>
              <p className="whitespace-pre-line">{selectedJob.description}</p>
            </div>
            {selectedJob.requirements && (
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900 mb-1.5">
                  Requirements &amp; Qualifications
                </h3>
                <p className="whitespace-pre-line">{selectedJob.requirements}</p>
              </div>
            )}
          </div>

          {renderShareBar(selectedJob)}
        </article>

        {/* Application Form */}
        {selectedJob.isOpen && showApply && (
          <form
            onSubmit={handleSubmitApplication}
            className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6 shadow-xs"
          >
            <div>
              <h3 className="font-display text-lg font-bold text-slate-950">
                Submit Your Application — {selectedJob.title}
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Complete your personal details, education, work experience, and upload your CV (PDF, DOC, DOCX, PNG, or JPG up to 2.5 MB).
              </p>
            </div>

            {submitSuccess && (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-900 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{submitSuccess}</span>
              </div>
            )}
            {submitError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
                {submitError}
              </div>
            )}

            {/* Personal Details */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                1. Personal Information
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
                  <input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Muhammad Ali"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Father Name</label>
                  <input
                    value={fatherName}
                    onChange={(e) => setFatherName(e.target.value)}
                    placeholder="Optional"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email Address *</label>
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone / WhatsApp *</label>
                  <input
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0300-1234567"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">CNIC</label>
                  <input
                    value={cnic}
                    onChange={(e) => setCnic(e.target.value)}
                    placeholder="38403-0000000-0"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">City *</label>
                  <input
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Sargodha"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Postal Address</label>
                  <input
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Street, area, sector"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            </div>

            {/* Education */}
            <div className="space-y-3 pt-4 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 inline-flex items-center gap-1.5">
                  <GraduationCap className="w-4 h-4 text-blue-600" /> 2. Education History *
                </h4>
                <button
                  type="button"
                  onClick={() => setEducation((prev) => [...prev, { ...EMPTY_EDU }])}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Degree
                </button>
              </div>
              {education.map((ed, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200"
                >
                  <input
                    required={idx === 0}
                    value={ed.degree}
                    onChange={(e) =>
                      setEducation((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, degree: e.target.value } : row))
                      )
                    }
                    placeholder="Degree / Certificate (e.g. BSCS)"
                    className="sm:col-span-4 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                  <input
                    required={idx === 0}
                    value={ed.institution}
                    onChange={(e) =>
                      setEducation((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, institution: e.target.value } : row
                        )
                      )
                    }
                    placeholder="University / Board / Institute"
                    className="sm:col-span-4 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                  <input
                    value={ed.passingYear}
                    onChange={(e) =>
                      setEducation((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, passingYear: e.target.value } : row
                        )
                      )
                    }
                    placeholder="Year (2024)"
                    className="sm:col-span-2 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-mono"
                  />
                  <div className="sm:col-span-2 flex gap-1.5">
                    <input
                      value={ed.grade}
                      onChange={(e) =>
                        setEducation((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, grade: e.target.value } : row
                          )
                        )
                      }
                      placeholder="CGPA / %"
                      className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                    />
                    {education.length > 1 && (
                      <button
                        type="button"
                        aria-label="Remove education row"
                        onClick={() => setEducation((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Experience */}
            <div className="space-y-3 pt-4 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 inline-flex items-center gap-1.5">
                  <Briefcase className="w-4 h-4 text-amber-600" /> 3. Work Experience
                </h4>
                <button
                  type="button"
                  onClick={() => setExperience((prev) => [...prev, { ...EMPTY_EXP }])}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Experience
                </button>
              </div>
              {experience.map((ex, idx) => (
                <div
                  key={idx}
                  className="space-y-2 p-3 rounded-xl bg-slate-50 border border-slate-200"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <input
                      value={ex.company}
                      onChange={(e) =>
                        setExperience((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, company: e.target.value } : row
                          )
                        )
                      }
                      placeholder="Company / Organization"
                      className="sm:col-span-4 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                    />
                    <input
                      value={ex.role}
                      onChange={(e) =>
                        setExperience((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, role: e.target.value } : row
                          )
                        )
                      }
                      placeholder="Job Title / Role"
                      className="sm:col-span-4 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                    />
                    <div className="sm:col-span-4 flex gap-1.5">
                      <input
                        value={ex.duration}
                        onChange={(e) =>
                          setExperience((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, duration: e.target.value } : row
                            )
                          )
                        }
                        placeholder="Duration (e.g. 2022–2025)"
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                      />
                      {experience.length > 1 && (
                        <button
                          type="button"
                          aria-label="Remove experience row"
                          onClick={() => setExperience((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <textarea
                    rows={2}
                    value={ex.summary}
                    onChange={(e) =>
                      setExperience((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, summary: e.target.value } : row
                        )
                      )
                    }
                    placeholder="Key responsibilities & achievements (optional)"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              ))}
            </div>

            {/* CV & Cover Letter */}
            <div className="space-y-3 pt-4 border-t border-slate-100">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                4. CV Upload &amp; Summary
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Upload CV / Resume * (PDF, DOC, DOCX, PNG, JPG · max 2.5 MB)
                  </label>
                  <label className="flex items-center gap-2.5 px-3 py-2.5 border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-slate-100 cursor-pointer text-xs text-slate-700">
                    <FileUp className="w-4 h-4 text-blue-600 shrink-0" />
                    <span className="truncate">{cvFileName || 'Choose your CV file...'}</span>
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
                      onChange={(e) => handleCvSelected(e.target.files?.[0] ?? null)}
                      className="sr-only"
                    />
                  </label>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Expected Monthly Salary
                  </label>
                  <input
                    value={expectedSalary}
                    onChange={(e) => setExpectedSalary(e.target.value)}
                    placeholder="e.g. PKR 75,000"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Cover Letter / Message to HR
                  </label>
                  <textarea
                    rows={3}
                    value={coverLetter}
                    onChange={(e) => setCoverLetter(e.target.value)}
                    placeholder="Tell us why you'd be a great fit for this role..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-6 py-2.5 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Submit Job Application
              </button>
            </div>
          </form>
        )}
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-5xl px-4 sm:px-6 py-10 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {departments.map((dept) => (
            <button
              key={dept}
              type="button"
              onClick={() => setDepartmentFilter(dept)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer capitalize ${
                departmentFilter === dept
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {dept === 'all' ? 'All Departments' : dept}
            </button>
          ))}
        </div>
        <span className="text-xs font-mono text-slate-500">
          {filteredJobs.length} open position{filteredJobs.length === 1 ? '' : 's'}
        </span>
      </div>

      {filteredJobs.length === 0 ? (
        <EmptyState
          icon={<Briefcase className="w-5 h-5" />}
          title="No open positions right now"
          description="Check back soon for new career openings across our fiber engineering, NOC, sales, and customer support teams."
        />
      ) : (
        <div className="space-y-4">
          {filteredJobs.map((job) => (
            <article
              key={job.id}
              className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3 transition-all duration-300 ease-out hover:scale-[1.015] hover:-translate-y-0.5 hover:border-amber-400 hover:shadow-lg hover:shadow-slate-900/10 motion-reduce:transition-none motion-reduce:hover:scale-100 motion-reduce:hover:translate-y-0"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                    <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                      {job.department}
                    </span>
                    <span className="text-slate-500">
                      {EMPLOYMENT_TYPE_LABELS[job.employmentType] || job.employmentType}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className={job.isOpen ? 'text-emerald-700 font-semibold' : 'text-rose-600 font-semibold'}>
                      Last Date: {job.lastDate}
                    </span>
                  </div>
                  <h2 className="font-display text-lg font-bold text-slate-950 flex items-center gap-2">
                    <Briefcase className="w-4 h-4 text-slate-600 shrink-0" />
                    <button
                      type="button"
                      onClick={() => selectJob(job.slug)}
                      className="text-left hover:text-amber-700 cursor-pointer"
                    >
                      {job.title}
                    </button>
                  </h2>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" /> {job.location}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Building2 className="w-3.5 h-3.5" /> {job.branchName}
                    </span>
                    {job.salaryRange && (
                      <span className="font-semibold text-slate-800">{job.salaryRange}</span>
                    )}
                  </div>
                  <p className="text-sm text-slate-600 line-clamp-2 pt-1">{job.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => selectJob(job.slug)}
                  className="px-4 py-2 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg whitespace-nowrap shrink-0 cursor-pointer self-start"
                >
                  {job.isOpen ? 'View & Apply' : 'View Details'}
                </button>
              </div>
              {renderShareBar(job)}
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
