import React, { useEffect, useState } from 'react';
import { Database, Download, FileCode2, Server } from 'lucide-react';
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
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(url, { headers });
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
    <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-700">
            <Server className="w-3.5 h-3.5" /> Hostinger Shared Hosting Kit (PHP 8.1+ / Laravel &amp; MySQL)
          </div>
          <h2 className="font-display text-base font-bold text-slate-900">
            Deploy Without Node.js Using PHP, Laravel &amp; MySQL
          </h2>
          <p className="text-xs text-slate-600 max-w-2xl leading-relaxed">
            AI Studio runs its live preview on Node.js, so these files provide the matching{' '}
            <strong>MySQL schema</strong>, <strong>PHP 8.1+ installer</strong>,{' '}
            <strong>PDO MySQL REST API bridge</strong>, and <strong>Laravel 11/12 migration &amp; routes</strong>{' '}
            for Hostinger shared hosting. Upload your built React <code>dist/</code> folder alongside these files into{' '}
            <code>public_html/</code>, then visit <code>/install.php</code>.
          </p>
        </div>

        <button
          type="button"
          onClick={() => triggerDownload('/api/install/export-mysql-seed', 'seed.sql', 'seed')}
          disabled={downloadingKey === 'seed'}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer shrink-0 disabled:opacity-50"
        >
          <Database className="w-3.5 h-3.5" />
          {downloadingKey === 'seed' ? 'Exporting...' : 'Export Current Data (seed.sql)'}
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg text-xs border bg-red-50 border-red-200 text-red-700">
          {error}
        </div>
      )}

      {files.length > 0 && (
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
      )}
    </div>
  );
};
