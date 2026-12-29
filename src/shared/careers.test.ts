import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildJobShareUrls,
  isJobOpenForApplications,
  slugifyJobTitle,
  validateCvAttachment,
  validateJobApplicationInput,
} from './careers.ts';
import { getCareerJobPath, parseCareerJobSlug } from './publicRoutes.ts';

describe('Careers & HR helpers', () => {
  it('slugifies job titles cleanly with optional unique suffix', () => {
    assert.equal(slugifyJobTitle('FTTH Network Engineer (NOC)'), 'ftth-network-engineer-noc');
    assert.equal(slugifyJobTitle('  Sales Lead — North! '), 'sales-lead-north');
    assert.equal(slugifyJobTitle('Field Tech', 'a1b2'), 'field-tech-a1b2');
    assert.equal(slugifyJobTitle('***'), 'career-opening');
  });

  it('checks whether a job is open for applications based on status and deadline', () => {
    assert.equal(isJobOpenForApplications({ status: 'published', lastDate: '2026-12-31' }, '2026-12-29'), true);
    assert.equal(isJobOpenForApplications({ status: 'published', lastDate: '2026-12-29' }, '2026-12-29'), true);
    assert.equal(isJobOpenForApplications({ status: 'published', lastDate: '2026-12-28' }, '2026-12-29'), false);
    assert.equal(isJobOpenForApplications({ status: 'draft', lastDate: '2026-12-31' }, '2026-12-29'), false);
    assert.equal(isJobOpenForApplications({ status: 'closed', lastDate: '2026-12-31' }, '2026-12-29'), false);
  });

  it('validates CV attachments and blocks unsafe MIME/extension types and oversize files', () => {
    const validPdf = validateCvAttachment({
      fileName: 'Ayesha_Khan_CV.pdf',
      mimeType: 'application/pdf',
      dataUrl: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4 fake test').toString('base64'),
    });
    assert.equal(validPdf.ok, true);

    const validDocx = validateCvAttachment({
      fileName: 'resume.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      dataUrl:
        'data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,' +
        Buffer.from('PK test').toString('base64'),
    });
    assert.equal(validDocx.ok, true);

    const svgAttempt = validateCvAttachment({
      fileName: 'cv.svg',
      mimeType: 'image/svg+xml',
      dataUrl: 'data:image/svg+xml;base64,' + Buffer.from('<svg></svg>').toString('base64'),
    });
    assert.equal(svgAttempt.ok, false);

    const htmlAttempt = validateCvAttachment({
      fileName: 'cv.html',
      mimeType: 'text/html',
      dataUrl: 'data:text/html;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64'),
    });
    assert.equal(htmlAttempt.ok, false);

    const disguisedExe = validateCvAttachment({
      fileName: 'cv.pdf',
      mimeType: 'application/pdf',
      dataUrl: 'data:application/x-msdownload;base64,TVqQAA==',
    });
    assert.equal(disguisedExe.ok, false);

    const tooBigBase64 = Buffer.alloc(2.6 * 1024 * 1024).toString('base64');
    const oversize = validateCvAttachment({
      fileName: 'huge.pdf',
      mimeType: 'application/pdf',
      dataUrl: `data:application/pdf;base64,${tooBigBase64}`,
    });
    assert.equal(oversize.ok, false);
  });

  it('validates complete job applications with education, experience, and CV', () => {
    const pdfDataUrl = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4 resume').toString('base64');
    const ok = validateJobApplicationInput({
      fullName: 'Bilal Ahmed',
      fatherName: 'Muhammad Ahmed',
      email: 'bilal@example.com',
      phone: '+92 300 5550123',
      cnic: '35202-1234567-1',
      city: 'Lahore',
      address: 'Johar Town',
      expectedSalary: 'PKR 120,000',
      coverLetter: 'Excited to contribute to FTTH expansion.',
      education: [{ degree: 'BS Telecom', institution: 'FAST', passingYear: '2022', grade: '3.6' }],
      experience: [{ company: 'FiberNet', role: 'NOC Engineer', duration: '2 years', summary: 'OLT ops' }],
      cvFileName: 'bilal-cv.pdf',
      cvMimeType: 'application/pdf',
      cvDataUrl: pdfDataUrl,
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.data.education.length, 1);
      assert.equal(ok.data.experience.length, 1);
      assert.equal(ok.data.cvFileName, 'bilal-cv.pdf');
    }

    const noEdu = validateJobApplicationInput({
      fullName: 'Bilal Ahmed',
      email: 'bilal@example.com',
      phone: '03005550123',
      city: 'Lahore',
      education: [],
      cvFileName: 'bilal-cv.pdf',
      cvMimeType: 'application/pdf',
      cvDataUrl: pdfDataUrl,
    });
    assert.equal(noEdu.ok, false);

    const badEmail = validateJobApplicationInput({
      fullName: 'Bilal Ahmed',
      email: 'not-an-email',
      phone: '03005550123',
      city: 'Lahore',
      education: [{ degree: 'BS CS', institution: 'NUST' }],
      cvFileName: 'bilal-cv.pdf',
      cvMimeType: 'application/pdf',
      cvDataUrl: pdfDataUrl,
    });
    assert.equal(badEmail.ok, false);
  });

  it('builds properly encoded social share URLs and career job paths', () => {
    const url = 'https://example.com/careers/ftth-network-engineer-noc';
    const share = buildJobShareUrls(url, 'FTTH Network Engineer', 'NexGen');
    assert.ok(share.whatsapp.startsWith('https://wa.me/?text='));
    assert.ok(share.facebook.includes(encodeURIComponent(url)));
    assert.ok(share.linkedin.includes(encodeURIComponent(url)));
    assert.ok(share.twitter.includes(encodeURIComponent(url)));
    assert.ok(share.email.startsWith('mailto:?subject='));

    assert.equal(parseCareerJobSlug('/careers/ftth-network-engineer-noc'), 'ftth-network-engineer-noc');
    assert.equal(parseCareerJobSlug('/careers/FTTH-Engineer/'), 'ftth-engineer');
    assert.equal(parseCareerJobSlug('/careers'), null);
    assert.equal(getCareerJobPath('FTTH-Engineer'), '/careers/ftth-engineer');
  });
});
