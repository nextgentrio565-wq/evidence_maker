'use client';

import { useEffect, useState } from 'react';
import { assembleVideo, buildManifest } from '../../lib/export';
import { getChunksOrdered, listCases } from '../../lib/storage';
import { formatIst, formatIstDate } from '../../lib/time';
import type { CaseRow } from '../../lib/types';

interface DownloadCase {
  row: CaseRow;
  videoUrl: string;
  manifestUrl: string;
  error: string | null;
}

export default function LibraryPage() {
  const [cases, setCases] = useState<DownloadCase[]>([]);
  const [message, setMessage] = useState('Loading cases…');

  useEffect(() => {
    let cancelled = false;
    const objectUrls: string[] = [];
    void (async () => {
      try {
        const rows = await listCases();
        const downloads = await Promise.all(rows.map(async row => {
          try {
            const video = await assembleVideo(row.case_id);
            const chunks = await getChunksOrdered(row.case_id);
            const manifest = await buildManifest(row, chunks, row.device.make_model);
            const videoUrl = URL.createObjectURL(video);
            const manifestUrl = URL.createObjectURL(new Blob(
              [JSON.stringify(manifest, null, 2)],
              { type: 'application/json' },
            ));
            objectUrls.push(videoUrl, manifestUrl);
            return { row, videoUrl, manifestUrl, error: null };
          } catch (error) {
            return {
              row,
              videoUrl: '',
              manifestUrl: '',
              error: error instanceof Error ? error.message : 'Case files could not be prepared.',
            };
          }
        }));
        if (!cancelled) {
          setCases(downloads);
          setMessage(downloads.length === 0 ? 'No cases recorded yet.' : '');
        }
      } catch (error) {
        if (!cancelled) {
          setMessage(error instanceof Error ? error.message : 'Cases could not be loaded.');
        }
      }
    })();

    return () => {
      cancelled = true;
      objectUrls.forEach(url => URL.revokeObjectURL(url));
    };
  }, []);

  return (
    <main>
      <h1>Case Library</h1>
      {message && <p role="status">{message}</p>}
      <ul>
        {cases.map(({ row, videoUrl, manifestUrl, error }) => (
          <li key={row.case_id}>
            <h2>{formatIstDate(row.start_timestamp)} {formatIst(row.start_timestamp)} IST</h2>
            <p>{row.chunk_count} chunks</p>
            {error
              ? <p role="alert">{error}</p>
              : (
                <p>
                  <a href={videoUrl} download={`evidence_${row.case_id}.${row.mime_type.toLowerCase().includes('mp4') ? 'mp4' : 'webm'}`}>
                    Download video
                  </a>
                  {' · '}
                  <a href={manifestUrl} download="manifest.json">Download manifest.json</a>
                </p>
              )}
          </li>
        ))}
      </ul>
    </main>
  );
}
