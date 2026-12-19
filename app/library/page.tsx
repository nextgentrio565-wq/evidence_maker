'use client';

import { useCallback, useEffect, useState } from 'react';
import CaseCard from '../../components/library/CaseCard';
import ExportChecklist from '../../components/library/ExportChecklist';
import StateSelect from '../../components/library/StateSelect';
import { startRetryLoop, retryPending } from '../../lib/anchor-client';
import { exportEvidencePack } from '../../lib/export';
import { getChunksOrdered, listCases, recoverInterruptedRecordings } from '../../lib/storage';
import { DEFAULT_STATE, type StateCode } from '../../lib/state-config';
import type { CaseRow, ChunkRow } from '../../lib/types';

interface LibraryCase {
  row: CaseRow;
  chunks: ChunkRow[];
}

interface CaseEntryProps {
  entry: LibraryCase;
}

function CaseEntry({ entry }: CaseEntryProps) {
  const [state, setState] = useState<StateCode>(DEFAULT_STATE);
  const [makeModel, setMakeModel] = useState(entry.row.device.make_model);
  const [checklistComplete, setChecklistComplete] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [exportMessage, setExportMessage] = useState('');

  const handleChecklistChange = useCallback((complete: boolean) => {
    setChecklistComplete(complete);
  }, []);

  const handleExport = async () => {
    setExporting(true);
    setExportError('');
    setExportMessage('');
    try {
      await exportEvidencePack(entry.row.case_id, state, makeModel);
      setExportMessage('Evidence Pack downloaded');
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Evidence Pack could not be exported.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <li>
      <CaseCard row={entry.row} chunks={entry.chunks} />
      <ExportChecklist onCompleteChange={handleChecklistChange} />
      <StateSelect
        state={state}
        makeModel={makeModel}
        onStateChange={setState}
        onMakeModelChange={setMakeModel}
      />
      <button
        type="button"
        className="export-button"
        disabled={!checklistComplete || exporting || entry.row.status !== 'COMPLETE'}
        onClick={() => void handleExport()}
      >
        {exporting ? 'Preparing Evidence Pack…' : 'Export Evidence Pack'}
      </button>
      {exportError && <p className="inline-message error" role="alert">{exportError}</p>}
      {exportMessage && <p className="inline-message" role="status">{exportMessage}</p>}
    </li>
  );
}

export default function LibraryPage() {
  const [cases, setCases] = useState<LibraryCase[]>([]);
  const [message, setMessage] = useState('Loading cases…');

  const refreshCaseChunks = useCallback(async (caseId: string) => {
    const chunks = await getChunksOrdered(caseId);
    setCases(current => current.map(entry => (
      entry.row.case_id === caseId ? { ...entry, chunks } : entry
    )));
  }, []);

  useEffect(() => {
    let cancelled = false;

    const stopRetryLoop = startRetryLoop(update => {
      if (!cancelled) {
        void refreshCaseChunks(update.caseId);
      }
    });
    void retryPending().catch(() => undefined);

    void (async () => {
      try {
        await recoverInterruptedRecordings();
        const rows = await listCases();
        const libraryCases = await Promise.all(rows.map(async row => ({
          row,
          chunks: await getChunksOrdered(row.case_id),
        })));
        if (!cancelled) {
          setCases(libraryCases);
          setMessage(libraryCases.length === 0 ? 'No cases recorded yet.' : '');
        }
      } catch (error) {
        if (!cancelled) {
          setMessage(error instanceof Error ? error.message : 'Cases could not be loaded.');
        }
      }
    })();

    return () => {
      cancelled = true;
      stopRetryLoop();
    };
  }, [refreshCaseChunks]);

  return (
    <main>
      <h1 className="screen-heading">Case Library</h1>
      {message && <p className="muted" role="status">{message}</p>}
      <p>Export soon; browser storage can be cleared.</p>
      <ul className="library-list">
        {cases.map(entry => (
          <CaseEntry key={entry.row.case_id} entry={entry} />
        ))}
      </ul>
    </main>
  );
}
