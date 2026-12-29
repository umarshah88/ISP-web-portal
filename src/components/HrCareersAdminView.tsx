import React, { useCallback, useEffect, useState } from 'react';
import {
  Briefcase,
  Check,
  Copy,
  Download,
  ExternalLink,
  Filter,
  Loader2,
  Pencil,
  Plus,
  Share2,
  Trash2,
  Users,
} from 'lucide-react';
import { apiRequest, getAuthToken } from '../api/client';
import {
  APPLICATION_STATUS_META,
  buildJobShareUrls,
  EMPLOYMENT_TYPE_LABELS,
  JOB_STATUS_LABELS,
} from '../shared/careers';
import { getCareerJobPath } from '../shared/publicRoutes';
import type {
  ApplicationStatus,
  Branch,
  JobEducationEntry,
  JobEmploymentType,
  JobExperienceEntry,
  JobPosting,
  JobStatus,
  User,
} from '../shared/types';
import { EmptyState } from './UiPrimitives';

interface AdminJobItem extends JobPosting {
  applicantCount?: number;
  isOpen?: boolean;
}

interface AdminApplicationItem {
  id: number;
  jobId: number;
  jobTitle: string;
  jobSlug: string;
  branchId: number | null;
  fullName: string;
  fatherName: string;
  email: string;
  phone: string;
  cnic: string;
  city: string;
  address: string;
  expectedSalary: string;
  coverLetter: string;
  education: JobEducationEntry[];
  experience: JobExperienceEntry[];
  cvFileName: string;
  cvMimeType: string;
  hasCv: boolean;
  status: ApplicationStatus;
  hrNotes: string;
  appliedAt: string;
  updatedAt: string;
}

export const HrCareersAdminView: React.FC<{
  activeUser: User;
  branches: Branch[];
}> = ({ activeUser, branches }) => {
  const [subTab, setSubTab] = useState<'jobs' | 'applications'>('jobs');
  const [jobs, setJobs] = useState<AdminJobItem[]>([]);
  const [applications, setApplications] = useState<AdminApplicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [jobDepartmentFilter, setJobDepartmentFilter] = useState<string>('all');
  const [appStatusFilter, setAppStatusFilter] = useState<string>('all');
  const [selectedApp, setSelectedApp] = useState<AdminApplicationItem | null>(null);

  const [showJobForm, setShowJobForm] = useState(false);
  const [editingJobId, setEditingJobId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const defaultDeadline = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const [jobForm, setJobForm] = useState({
    branchId: activeUser.role === 'super-admin' ? '' : String(activeUser.branchId ?? ''),
    title: '',
    department: 'Network Operations',
    location: branches[0]?.city || 'Sargodha',
    employmentType: 'full-time' as JobEmploymentType,
    salaryRange: '',
    description: '',
    requirements: '',
    lastDate: defaultDeadline,
    status: 'published' as JobStatus,
    notifyEmail: 'hr@nexgentele.com',
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [jRes, aRes] = await Promise.all([
        apiRequest<{ jobs: AdminJobItem[] }>('/api/hr/jobs', {}, activeUser.id),
        apiRequest<{ applications: AdminApplicationItem[] }>('/api/hr/applications', {}, activeUser.id),
      ]);
      setJobs(Array.isArray(jRes.jobs) ? jRes.jobs : []);
      setApplications(Array.isArray(aRes.applications) ? aRes.applications : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load HR data.');
    } finally {
      setLoading(false);
    }
  }, [activeUser.id]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const resetForm = () => {
    setEditingJobId(null);
    setJobForm({
      branchId: activeUser.role === 'super-admin' ? '' : String(activeUser.branchId ?? ''),
      title: '',
      department: 'Network Operations',
      location: branches[0]?.city || 'Sargodha',
      employmentType: 'full-time',
      salaryRange: '',
      description: '',
      requirements: '',
      lastDate: defaultDeadline,
      status: 'published',
      notifyEmail: 'hr@nexgentele.com',
    });
  };

  const openEdit = (j: AdminJobItem) => {
    setEditingJobId(j.id);
    setJobForm({
      branchId: j.branchId === null ? '' : String(j.branchId),
      title: j.title,
      department: j.department,
      location: j.location,
      employmentType: j.employmentType,
      salaryRange: j.salaryRange,
      description: j.description,
      requirements: j.requirements,
      lastDate: j.lastDate,
      status: j.status,
      notifyEmail: j.notifyEmail || 'hr@nexgentele.com',
    });
    setShowJobForm(true);
  };

  const handleSaveJob = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payload = {
        ...jobForm,
        branchId: jobForm.branchId === '' ? null : Number(jobForm.branchId),
      };
      if (editingJobId) {
        await apiRequest(`/api/hr/jobs/${editingJobId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }, activeUser.id);
        setNotice('Job posting updated.');
      } else {
        await apiRequest('/api/hr/jobs', {
          method: 'POST',
          body: JSON.stringify(payload),
        }, activeUser.id);
        setNotice('Job posting published and live on /careers.');
      }
      setShowJobForm(false);
      resetForm();
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save job posting.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteJob = async (id: number) => {
    setError(null);
    try {
      await apiRequest(`/api/hr/jobs/${id}`, { method: 'DELETE' }, activeUser.id);
      setNotice('Job posting deleted.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete job posting.');
    }
  };

  const handleUpdateApplication = async (
    appId: number,
    patch: { status?: ApplicationStatus; hrNotes?: string }
  ) => {
    setError(null);
    try {
      const res = await apiRequest<{ application: AdminApplicationItem }>(
        `/api/hr/applications/${appId}`,
        { method: 'PATCH', body: JSON.stringify(patch) },
        activeUser.id
      );
      setNotice('Application status updated & applicant email queued.');
      setSelectedApp(res.application);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update application.');
    }
  };

  const handleDownloadCv = async (app: AdminApplicationItem) => {
    try {
      const token = getAuthToken();
      const resp = await fetch(`/api/hr/applications/${app.id}/cv`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'same-origin',
      });
      if (!resp.ok) throw new Error('Unable to download CV file.');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = app.cvFileName || `cv-${app.id}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download CV.');
    }
  };

  const copyShareUrl = async (job: AdminJobItem) => {
    const abs = `${window.location.origin}${getCareerJobPath(job.slug)}`;
    try {
      await navigator.clipboard.writeText(abs);
      setCopiedId(job.id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setCopiedId(null);
    }
  };

  const STANDARD_DEPARTMENTS = ['Engineering', 'Sales', 'Field Ops', 'Support'] as const;

  const matchesDepartmentFilter = (jobDept: string, filter: string): boolean => {
    if (filter === 'all') return true;
    const norm = jobDept.trim().toLowerCase();
    const target = filter.trim().toLowerCase();
    if (norm === target) return true;
    if (target === 'sales') return /sales|marketing|growth|commercial/.test(norm);
    if (target === 'support') return /support|helpdesk|customer\s*care/.test(norm);
    if (target === 'field ops') return /field|ops|splic|install|maintenance/.test(norm) && !/network\s+operations/.test(norm);
    if (target === 'engineering') return /engineer|network|noc|software|tech/.test(norm);
    return norm === target;
  };

  const extraDepartments = Array.from(
    new Set(
      jobs
        .map((j) => (j.department || '').trim())
        .filter(
          (d) =>
            Boolean(d) &&
            !STANDARD_DEPARTMENTS.some((std) => matchesDepartmentFilter(d, std))
        )
    )
  ).sort();

  const filteredJobs = jobs.filter((j) =>
    matchesDepartmentFilter(j.department || '', jobDepartmentFilter)
  );

  const filteredApps =
    appStatusFilter === 'all'
      ? applications
      : applications.filter((a) => a.status === appStatusFilter);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-950">
            HR &amp; Careers Management
          </h2>
          <p className="text-xs text-slate-500">
            Post shareable job openings with deadlines, receive candidate profiles &amp; CVs, and track hiring stages.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              resetForm();
              setShowJobForm((prev) => !prev);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Post New Job
          </button>
          <a
            href="/careers"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white hover:bg-slate-50 text-slate-700"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Public Careers Page
          </a>
        </div>
      </div>

      {notice && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
          {notice}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
          {error}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-medium text-slate-500">Published Openings</div>
          <div className="font-mono text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {jobs.filter((j) => j.status === 'published').length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-medium text-slate-500">Total Applicants</div>
          <div className="font-mono text-2xl font-bold text-blue-700 mt-1 tabular-nums">
            {applications.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-medium text-slate-500">New Unreviewed</div>
          <div className="font-mono text-2xl font-bold text-amber-700 mt-1 tabular-nums">
            {applications.filter((a) => a.status === 'new').length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-medium text-slate-500">Shortlisted / Interview</div>
          <div className="font-mono text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
            {applications.filter((a) => a.status === 'shortlisted' || a.status === 'interview').length}
          </div>
        </div>
      </div>

      {/* Create / Edit Job Form */}
      {showJobForm && (
        <form
          onSubmit={handleSaveJob}
          className="bg-white border border-amber-300 rounded-xl p-5 space-y-4 shadow-xs"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-slate-900">
              {editingJobId ? 'Edit Job Posting' : 'Publish New Career Opening'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowJobForm(false);
                resetForm();
              }}
              className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Job Title *</label>
              <input
                required
                value={jobForm.title}
                onChange={(e) => setJobForm({ ...jobForm, title: e.target.value })}
                placeholder="e.g. NOC Support Engineer"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
              <input
                list="hr-department-options"
                value={jobForm.department}
                onChange={(e) => setJobForm({ ...jobForm, department: e.target.value })}
                placeholder="Engineering / Sales / Field Ops / Support"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <datalist id="hr-department-options">
                {STANDARD_DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Location / City *</label>
              <input
                required
                value={jobForm.location}
                onChange={(e) => setJobForm({ ...jobForm, location: e.target.value })}
                placeholder="Sargodha / All Branches"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Employment Type</label>
              <select
                value={jobForm.employmentType}
                onChange={(e) =>
                  setJobForm({ ...jobForm, employmentType: e.target.value as JobEmploymentType })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="full-time">Full-Time</option>
                <option value="part-time">Part-Time</option>
                <option value="contract">Contract</option>
                <option value="internship">Internship</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Last Date to Apply *</label>
              <input
                required
                type="date"
                value={jobForm.lastDate}
                onChange={(e) => setJobForm({ ...jobForm, lastDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Salary Range</label>
              <input
                value={jobForm.salaryRange}
                onChange={(e) => setJobForm({ ...jobForm, salaryRange: e.target.value })}
                placeholder="PKR 55,000 – 90,000"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">HR Alert Email</label>
              <input
                type="email"
                value={jobForm.notifyEmail}
                onChange={(e) => setJobForm({ ...jobForm, notifyEmail: e.target.value })}
                placeholder="hr@nexgentele.com"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
              <select
                value={jobForm.status}
                onChange={(e) => setJobForm({ ...jobForm, status: e.target.value as JobStatus })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="published">Published (Live)</option>
                <option value="draft">Draft (Hidden)</option>
                <option value="closed">Closed</option>
              </select>
            </div>
            {activeUser.role === 'super-admin' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Branch Scope</label>
                <select
                  value={jobForm.branchId}
                  onChange={(e) => setJobForm({ ...jobForm, branchId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Central HQ / All Branches</option>
                  {branches.map((b) => (
                    <option key={b.id} value={String(b.id)}>
                      {b.name} ({b.city})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Job Description *
              </label>
              <textarea
                required
                rows={3}
                value={jobForm.description}
                onChange={(e) => setJobForm({ ...jobForm, description: e.target.value })}
                placeholder="Describe responsibilities, day-to-day tasks, and team environment..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Requirements &amp; Qualifications
              </label>
              <textarea
                rows={2}
                value={jobForm.requirements}
                onChange={(e) => setJobForm({ ...jobForm, requirements: e.target.value })}
                placeholder="Required degree, experience years, technical tools..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {editingJobId ? 'Save Changes' : 'Publish Job Posting'}
            </button>
          </div>
        </form>
      )}

      {/* Sub-tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setSubTab('jobs')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
            subTab === 'jobs' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Briefcase className="w-3.5 h-3.5" /> Job Postings ({jobs.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('applications')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
            subTab === 'applications'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Users className="w-3.5 h-3.5" /> Applications &amp; CVs ({applications.length})
        </button>
      </div>

      {loading ? (
        <div className="p-8 text-center text-xs text-slate-500">Loading HR records...</div>
      ) : subTab === 'jobs' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Filter className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <label
                htmlFor="hr-job-dept-filter"
                className="text-xs font-semibold text-slate-700 whitespace-nowrap"
              >
                Department:
              </label>
              <select
                id="hr-job-dept-filter"
                value={jobDepartmentFilter}
                onChange={(e) => setJobDepartmentFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-400"
              >
                <option value="all">All Departments</option>
                {STANDARD_DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
                {extraDepartments.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </div>
            <span className="text-xs font-mono text-slate-500">
              Showing {filteredJobs.length} of {jobs.length} posting{jobs.length === 1 ? '' : 's'}
            </span>
          </div>

          {jobs.length === 0 ? (
            <EmptyState
              icon={<Briefcase className="w-5 h-5" />}
              title="No job postings yet"
              description="Post your first opening to start accepting online applications with CVs and shareable links."
              actionLabel="Post New Job"
              onAction={() => setShowJobForm(true)}
            />
          ) : filteredJobs.length === 0 ? (
            <EmptyState
              icon={<Filter className="w-5 h-5" />}
              title={`No ${jobDepartmentFilter} job postings found`}
              description="Try switching the department filter back to All Departments or post a new role in this department."
              actionLabel="Show All Departments"
              onAction={() => setJobDepartmentFilter('all')}
            />
          ) : (
            <div className="space-y-3">
              {filteredJobs.map((job) => {
              const shareUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}${getCareerJobPath(job.slug)}`;
              const share = buildJobShareUrls(shareUrl, job.title);
              return (
                <div
                  key={job.id}
                  className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-sm font-bold text-slate-950">
                          {job.title}
                        </h3>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                            job.status === 'published'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : job.status === 'closed'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {JOB_STATUS_LABELS[job.status]}
                        </span>
                        <span className="text-[11px] font-mono text-blue-700 font-semibold">
                          {job.applicantCount ?? 0} applicants
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5">
                        <span>{job.department}</span>
                        <span>{job.location}</span>
                        <span>{EMPLOYMENT_TYPE_LABELS[job.employmentType]}</span>
                        <span className="font-mono">Last Date: {job.lastDate}</span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void copyShareUrl(job)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                      >
                        {copiedId === job.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedId === job.id ? 'Copied' : 'Copy Link'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(job)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteJob(job.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-[11px]">
                    <span className="inline-flex items-center gap-1 text-slate-500 font-medium">
                      <Share2 className="w-3 h-3" /> Social Share:
                    </span>
                    <a
                      href={share.whatsapp}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-emerald-700 font-semibold hover:underline"
                    >
                      WhatsApp
                    </a>
                    <a
                      href={share.facebook}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-700 font-semibold hover:underline"
                    >
                      Facebook
                    </a>
                    <a
                      href={share.linkedin}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-slate-700 font-semibold hover:underline"
                    >
                      LinkedIn
                    </a>
                    <span className="text-slate-400 font-mono truncate max-w-xs">
                      {getCareerJobPath(job.slug)}
                    </span>
                  </div>
                </div>
              );
            })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {['all', 'new', 'shortlisted', 'interview', 'offered', 'hired', 'rejected'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setAppStatusFilter(st)}
                className={`px-3 py-1 text-xs font-semibold rounded-lg border capitalize cursor-pointer ${
                  appStatusFilter === st
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          {filteredApps.length === 0 ? (
            <EmptyState
              icon={<Users className="w-5 h-5" />}
              title="No applications match this filter"
              description="Share your published job links on WhatsApp, Facebook, and LinkedIn to attract qualified candidates."
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-6 space-y-2.5">
                {filteredApps.map((app) => {
                  const meta = APPLICATION_STATUS_META[app.status];
                  const active = selectedApp?.id === app.id;
                  return (
                    <button
                      key={app.id}
                      type="button"
                      onClick={() => setSelectedApp(app)}
                      className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                        active
                          ? 'bg-blue-50/70 border-blue-400'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 truncate">
                            {app.fullName}
                          </div>
                          <div className="text-xs text-slate-600 truncate">{app.jobTitle}</div>
                          <div className="text-[11px] font-mono text-slate-500 mt-1">
                            {app.city} · {app.phone}
                          </div>
                        </div>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded border shrink-0 ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="lg:col-span-6">
                {!selectedApp ? (
                  <EmptyState
                    title="Select an applicant"
                    description="Click any candidate on the left to inspect education, experience, download their CV, and update hiring stage."
                  />
                ) : (
                  <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display text-base font-bold text-slate-950">
                          {selectedApp.fullName}
                        </h3>
                        <p className="text-xs text-slate-600">{selectedApp.jobTitle}</p>
                        <p className="text-xs font-mono text-slate-500 mt-0.5">
                          {selectedApp.email} · {selectedApp.phone}
                        </p>
                      </div>
                      {selectedApp.hasCv && (
                        <button
                          type="button"
                          onClick={() => void handleDownloadCv(selectedApp)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" /> Download CV
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-3 rounded-lg border border-slate-100">
                      <div>
                        <span className="text-slate-500 block">City</span>
                        <span className="font-semibold text-slate-800">{selectedApp.city}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Expected Salary</span>
                        <span className="font-semibold text-slate-800">
                          {selectedApp.expectedSalary || '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">CNIC</span>
                        <span className="font-mono text-slate-800">{selectedApp.cnic || '—'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">CV File</span>
                        <span className="font-mono text-slate-800 truncate block">
                          {selectedApp.cvFileName || '—'}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <h4 className="text-xs font-bold text-slate-900">Education</h4>
                      {(selectedApp.education ?? []).map((ed, idx) => (
                        <div key={idx} className="text-xs text-slate-700 bg-slate-50 p-2 rounded border border-slate-100">
                          <strong>{ed.degree}</strong> — {ed.institution}
                          {(ed.passingYear || ed.grade) && (
                            <span className="text-slate-500 font-mono">
                              {' '}
                              ({[ed.passingYear, ed.grade].filter(Boolean).join(' · ')})
                            </span>
                          )}
                        </div>
                      ))}
                    </div>

                    {(selectedApp.experience ?? []).length > 0 && (
                      <div className="space-y-1.5">
                        <h4 className="text-xs font-bold text-slate-900">Experience</h4>
                        {selectedApp.experience.map((ex, idx) => (
                          <div key={idx} className="text-xs text-slate-700 bg-slate-50 p-2 rounded border border-slate-100">
                            <strong>{ex.role}</strong> at {ex.company}{' '}
                            {ex.duration && <span className="text-slate-500 font-mono">({ex.duration})</span>}
                            {ex.summary && <p className="mt-1 text-slate-600">{ex.summary}</p>}
                          </div>
                        ))}
                      </div>
                    )}

                    {selectedApp.coverLetter && (
                      <div className="space-y-1">
                        <h4 className="text-xs font-bold text-slate-900">Cover Letter</h4>
                        <p className="text-xs text-slate-600 whitespace-pre-line">
                          {selectedApp.coverLetter}
                        </p>
                      </div>
                    )}

                    <div className="pt-3 border-t border-slate-100 space-y-2.5">
                      <label className="block text-xs font-bold text-slate-900">
                        Update Hiring Stage (emails applicant)
                      </label>
                      <select
                        value={selectedApp.status}
                        onChange={(e) =>
                          void handleUpdateApplication(selectedApp.id, {
                            status: e.target.value as ApplicationStatus,
                          })
                        }
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="new">New</option>
                        <option value="shortlisted">Shortlisted</option>
                        <option value="interview">Interview</option>
                        <option value="offered">Offered</option>
                        <option value="hired">Hired</option>
                        <option value="rejected">Rejected</option>
                      </select>
                      <textarea
                        rows={2}
                        value={selectedApp.hrNotes}
                        onChange={(e) =>
                          setSelectedApp({ ...selectedApp, hrNotes: e.target.value })
                        }
                        placeholder="Internal HR notes..."
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void handleUpdateApplication(selectedApp.id, {
                            hrNotes: selectedApp.hrNotes,
                          })
                        }
                        className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
                      >
                        Save HR Notes
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
