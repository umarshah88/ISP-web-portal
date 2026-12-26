import React, { useEffect, useState } from 'react';
import { Database, Download, FileCode2, PackageCheck, Server } from 'lucide-react';
import { apiRequest, getAuthToken } from '../api/client';

interface ManifestFile {
  key: string;
  downloadName: string;
  targetPath: string;
  description: string;
}

export const HostingerExportCard: React.FC = () => {
  const [files, setFiles] = useState<ManifestFile[]>([]);
  const [error, setError] = useState('');
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiRequest<{ files: ManifestFile[] }>('/api/install/hostinger-manifest')
      .then((res) => {
        if (active) setFiles(res.files || []);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load export kit.');
      });
    return () => {
      active = false;
    };
  }, []);

  const triggerDownload = async (url: string, filename: string, key: string) => {
    setDownloadingKey(key);
    setError('');
    try {
      const token = getAuthToken();
      const headers: Record<string, string> = {};
      if (token) {
        headers.Authorization = `Bearer ${token}`;
        headers['X-Auth-Token'] = token;
      }
      const res = await fetch(url, { headers, credentials: 'same-origin' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Download failed.');
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloadingKey(null);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-700">
            <Server className="w-3.5 h-3.5" /> Hostinger Shared Hosting Kit (PHP 8.1+ / Laravel &amp; MySQL)
          </div>
          <h2 className="font-display text-base font-bold text-slate-900">
            Complete Hostinger ZIP with Auto-Start Installer &amp; MySQL (.sql)
          </h2>
          <p className="text-xs text-slate-600 max-w-2xl leading-relaxed">
            Download the complete ZIP, upload &amp; extract it directly into Hostinger{' '}
            <code>public_html/</code>, and visit <strong>nexgentele.com</strong>. The{' '}
            <code>index.php</code> front controller automatically launches the Setup Wizard,
            checks PHP extensions &amp; permissions, imports <code>database/schema.sql</code> and{' '}
            <code>database/seed.sql</code>, creates your Super Admin account, and locks itself.
            The ZIP also includes the Laravel 11/12 files and full source code under{' '}
            <code>source/</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              triggerDownload(
                '/api/install/download-hostinger-zip',
                'nexgentele-hostinger-php-mysql-complete.zip',
                'complete-zip'
              )
            }
            disabled={downloadingKey === 'complete-zip'}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg cursor-pointer disabled:opacity-50"
          >
            <PackageCheck className="w-4 h-4" />
            {downloadingKey === 'complete-zip'
              ? 'Building ZIP...'
              : 'Download Complete Hostinger ZIP'}
          </button>

          <button
            type="button"
            onClick={() => triggerDownload('/api/install/export-mysql-seed', 'seed.sql', 'seed')}
            disabled={downloadingKey === 'seed'}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50"
          >
            <Database className="w-3.5 h-3.5" />
            {downloadingKey === 'seed' ? 'Exporting...' : 'Export seed.sql'}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg text-xs border bg-red-50 border-red-200 text-red-700">
          {error}
        </div>
      )}

      {files.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Or Download Individual Files
          </div>
          <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
            {files.map((file) => (
              <div
                key={file.key}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <FileCode2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span className="font-semibold text-slate-900">{file.downloadName}</span>
                    <code className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                      {file.targetPath}
                    </code>
                  </div>
                  <p className="text-slate-500 mt-0.5">{file.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    triggerDownload(
                      `/api/install/hostinger-file/${encodeURIComponent(file.key)}`,
                      file.downloadName,
                      file.key
                    )
                  }
                  disabled={downloadingKey === file.key}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  {downloadingKey === file.key ? 'Downloading...' : 'Download'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
