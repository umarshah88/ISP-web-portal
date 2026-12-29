import type {
  ApplicationStatus,
  JobApplication,
  JobEducationEntry,
  JobEmploymentType,
  JobExperienceEntry,
  JobPosting,
  JobStatus,
} from './types.ts';

export const ALLOWED_CV_EXTENSIONS = new Set(['pdf', 'doc', 'docx', 'png', 'jpg', 'jpeg']);

export const ALLOWED_CV_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/png',
  'image/jpeg',
]);

export const MAX_CV_BYTES = 2.5 * 1024 * 1024; // 2.5 MB raw file size cap

export const EMPLOYMENT_TYPE_LABELS: Record<JobEmploymentType, string> = {
  'full-time': 'Full-Time',
  'part-time': 'Part-Time',
  contract: 'Contract',
  internship: 'Internship',
};

export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  draft: 'Draft',
  published: 'Published',
  closed: 'Closed',
};

export const APPLICATION_STATUS_META: Record<
  ApplicationStatus,
  { label: string; badgeClass: string }
> = {
  new: { label: 'New', badgeClass: 'bg-blue-50 text-blue-700 border-blue-200' },
  shortlisted: { label: 'Shortlisted', badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  interview: { label: 'Interview', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  offered: { label: 'Offered', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  hired: { label: 'Hired', badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
  rejected: { label: 'Rejected', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' },
};

export function slugifyJobTitle(title: string, uniqueSuffix?: string | number): string {
  const base = title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  const safeBase = base || 'career-opening';
  if (uniqueSuffix !== undefined && uniqueSuffix !== '') {
    const suf = String(uniqueSuffix).toLowerCase().replace(/[^a-z0-9]+/g, '');
    return suf ? `${safeBase}-${suf}` : safeBase;
  }
  return safeBase;
}

export function isJobOpenForApplications(
  job: Pick<JobPosting, 'status' | 'lastDate'>,
  nowIsoDate = new Date().toISOString().slice(0, 10)
): boolean {
  if (job.status !== 'published') return false;
  const last = String(job.lastDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(last)) return true;
  return last >= nowIsoDate;
}

export function validateCvAttachment(input: {
  fileName: unknown;
  mimeType: unknown;
  dataUrl: unknown;
}): { ok: true; fileName: string; mimeType: string; dataUrl: string; byteSize: number } | { ok: false; error: string } {
  const rawName = String(input.fileName ?? '').trim();
  const safeName = rawName.replace(/[^A-Za-z0-9._ -]/g, '_').slice(0, 120);
  if (!safeName) {
    return { ok: false, error: 'Please attach your CV file (PDF, DOC, DOCX, PNG, or JPG).' };
  }
  const ext = safeName.includes('.') ? safeName.split('.').pop()!.toLowerCase() : '';
  if (!ALLOWED_CV_EXTENSIONS.has(ext)) {
    return { ok: false, error: 'CV must be PDF, DOC, DOCX, PNG, or JPG (HTML/SVG/executables are blocked).' };
  }
  const dataUrl = String(input.dataUrl ?? '').trim();
  const match = dataUrl.match(/^data:([A-Za-z0-9.+\/-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    return { ok: false, error: 'Invalid CV file payload. Please re-select your CV file.' };
  }
  const detectedMime = match[1].toLowerCase();
  const declaredMime = String(input.mimeType ?? '').toLowerCase().trim() || detectedMime;
  if (!ALLOWED_CV_MIME_TYPES.has(detectedMime)) {
    return { ok: false, error: `Unsupported CV MIME type (${detectedMime}). Use PDF, DOC, DOCX, PNG, or JPG.` };
  }
  const base64Clean = match[2].replace(/\s+/g, '');
  const approxBytes = Math.floor((base64Clean.length * 3) / 4);
  if (approxBytes <= 0 || approxBytes > MAX_CV_BYTES) {
    return { ok: false, error: 'CV file size must be between 1 byte and 2.5 MB.' };
  }
  const finalMime = ALLOWED_CV_MIME_TYPES.has(declaredMime) ? declaredMime : detectedMime;
  return {
    ok: true,
    fileName: safeName,
    mimeType: finalMime,
    dataUrl: `data:${finalMime};base64,${base64Clean}`,
    byteSize: approxBytes,
  };
}

export function sanitizeEducationList(raw: unknown): JobEducationEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 12)
    .map((item) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      return {
        degree: String(obj.degree ?? '').trim().slice(0, 120),
        institution: String(obj.institution ?? '').trim().slice(0, 160),
        passingYear: String(obj.passingYear ?? '').trim().slice(0, 10),
        grade: String(obj.grade ?? '').trim().slice(0, 40),
      };
    })
    .filter((e) => e.degree || e.institution);
}

export function sanitizeExperienceList(raw: unknown): JobExperienceEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 12)
    .map((item) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      return {
        company: String(obj.company ?? '').trim().slice(0, 140),
        role: String(obj.role ?? '').trim().slice(0, 120),
        duration: String(obj.duration ?? '').trim().slice(0, 80),
        summary: String(obj.summary ?? '').trim().slice(0, 500),
      };
    })
    .filter((e) => e.company || e.role);
}

export function validateJobApplicationInput(raw: Record<string, unknown>):
  | {
      ok: true;
      data: Omit<
        JobApplication,
        'id' | 'jobId' | 'jobTitle' | 'jobSlug' | 'branchId' | 'status' | 'hrNotes' | 'appliedAt' | 'updatedAt'
      >;
    }
  | { ok: false; error: string } {
  const fullName = String(raw.fullName ?? '').trim().slice(0, 140);
  const fatherName = String(raw.fatherName ?? '').trim().slice(0, 140);
  const email = String(raw.email ?? '').trim().toLowerCase().slice(0, 160);
  const phone = String(raw.phone ?? '').trim().slice(0, 40);
  const cnic = String(raw.cnic ?? '').trim().slice(0, 25);
  const city = String(raw.city ?? '').trim().slice(0, 80);
  const address = String(raw.address ?? '').trim().slice(0, 300);
  const expectedSalary = String(raw.expectedSalary ?? '').trim().slice(0, 60);
  const coverLetter = String(raw.coverLetter ?? '').trim().slice(0, 2500);

  if (fullName.length < 2) {
    return { ok: false, error: 'Please enter your full name.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  if (phone.replace(/\D/g, '').length < 10) {
    return { ok: false, error: 'Please enter a valid phone / WhatsApp number.' };
  }
  if (!city) {
    return { ok: false, error: 'Please enter your city.' };
  }
  const education = sanitizeEducationList(raw.education);
  if (education.length === 0) {
    return { ok: false, error: 'Please add at least one education record.' };
  }
  const experience = sanitizeExperienceList(raw.experience);
  const cvCheck = validateCvAttachment({
    fileName: raw.cvFileName,
    mimeType: raw.cvMimeType,
    dataUrl: raw.cvDataUrl,
  });
  if (!cvCheck.ok) {
    return { ok: false, error: cvCheck.error };
  }
  return {
    ok: true,
    data: {
      fullName,
      fatherName,
      email,
      phone,
      cnic,
      city,
      address,
      expectedSalary,
      coverLetter,
      education,
      experience,
      cvFileName: cvCheck.fileName,
      cvMimeType: cvCheck.mimeType,
      cvDataUrl: cvCheck.dataUrl,
    },
  };
}

export function buildJobShareUrls(
  jobUrl: string,
  title: string,
  companyName = 'NexGen Telecommunication'
) {
  const text = `${title} — We're hiring at ${companyName}! Apply online:`;
  const encUrl = encodeURIComponent(jobUrl);
  const encText = encodeURIComponent(`${text} ${jobUrl}`);
  const encTitle = encodeURIComponent(`${title} | ${companyName}`);
  return {
    whatsapp: `https://wa.me/?text=${encText}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encUrl}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encUrl}`,
    twitter: `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encUrl}`,
    email: `mailto:?subject=${encTitle}&body=${encText}`,
  };
}
