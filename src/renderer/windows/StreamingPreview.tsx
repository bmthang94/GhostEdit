import React, { useEffect, useState, useMemo } from 'react';
import DiffMatchPatch from 'diff-match-patch';
import DiffView from '../components/DiffView';
import type { CorrectionPreview, DiffSegment } from '../../shared/types';

/**
 * Interactive diff preview overlay.
 * Shows original vs corrected text side-by-side with Accept/Reject buttons.
 * User must explicitly accept to paste, or reject/close to cancel.
 */

const dmp = new DiffMatchPatch();

function computeDiff(original: string, corrected: string): DiffSegment[] {
  const diffs = dmp.diff_main(original, corrected);
  dmp.diff_cleanupSemantic(diffs);

  return diffs.map(([op, text]: [number, string]) => ({
    kind: op === 0 ? 'equal' : op === -1 ? 'deletion' : 'insertion',
    text,
  })) as DiffSegment[];
}

export default function StreamingPreview() {
  const [preview, setPreview] = useState<CorrectionPreview>();
  const [decisionError, setDecisionError] = useState(false);
  const { id, original = '', corrected = '', copy } = preview ?? {};

  useEffect(() => {
    const unsubscribe = window.ghostedit.onShowCorrection(setPreview);
    window.ghostedit.previewReady();
    return unsubscribe;
  }, []);

  const decide = async (accept: boolean) => {
    if (!id) return;
    try {
      const result = await (accept
        ? window.ghostedit.acceptCorrection(id)
        : window.ghostedit.rejectCorrection(id));
      setDecisionError(!result.success);
    } catch {
      setDecisionError(true);
    }
  };

  const segments = useMemo(
    () => (original && corrected ? computeDiff(original, corrected) : []),
    [original, corrected],
  );

  const additions = segments.filter((s) => s.kind === 'insertion').length;
  const deletions = segments.filter((s) => s.kind === 'deletion').length;

  return (
    <div className="flex flex-col h-screen backdrop-blur-2xl bg-black/65 border border-white/[0.08] rounded-xl overflow-hidden text-white/90" onKeyDown={(event) => { if (event.key === 'Escape') void decide(false); }}>
      {/* Title bar */}
      <div className="h-10 flex items-center justify-between px-4 border-b border-white/[0.08] shrink-0">
        <span className="text-sm font-medium text-white/70">Review Correction</span>
      </div>

      {/* Status bar */}
      <div className="flex items-center gap-3 px-4 py-2 text-xs text-white/40 border-b border-white/[0.08] shrink-0">
        {corrected ? (
          <span>
            {additions} addition{additions !== 1 ? 's' : ''}, {deletions} deletion
            {deletions !== 1 ? 's' : ''}
          </span>
        ) : (
          <div className="flex items-center gap-2">
            <span className="inline-block w-3 h-3 border-2 border-blue-400/40 border-t-blue-400 rounded-full animate-spin" />
            <span>Loading...</span>
          </div>
        )}
      </div>

      {/* Side-by-side diff */}
      <div className="flex flex-1 overflow-hidden">
        <div className="w-1/2 overflow-y-auto p-4 border-r border-white/[0.08]">
          <h3 className="text-xs font-medium text-white/40 uppercase mb-2">Original</h3>
          {segments.length > 0 ? (
            <DiffView segments={segments} side="original" />
          ) : (
            <p className="text-sm text-white/40 whitespace-pre-wrap">{original}</p>
          )}
        </div>
        <div className="w-1/2 overflow-y-auto p-4">
          <h3 className="text-xs font-medium text-white/40 uppercase mb-2">Corrected</h3>
          {segments.length > 0 ? (
            <DiffView segments={segments} side="corrected" correctionId={id} />
          ) : (
            <p className="text-sm text-white/40 whitespace-pre-wrap">
              {corrected || 'Waiting...'}
            </p>
          )}
        </div>
      </div>

      {decisionError && <p role="alert" className="px-4 text-sm text-red-400">The decision could not be recorded. Close the preview and select the text again.</p>}
      {id && (
        <div className="flex items-center justify-end gap-3 px-4 py-3 border-t border-white/[0.08] shrink-0">
          <button
            onClick={() => void decide(false)}
            className="px-4 py-1.5 rounded-lg bg-white/10 text-white/70 text-[13px] font-medium hover:bg-white/15 transition-colors"
          >
            Reject
          </button>
          <button
            onClick={() => void decide(true)}
            className="px-4 py-1.5 rounded-lg bg-blue-500 text-white text-[13px] font-medium hover:bg-blue-400 transition-colors"
          >
            {copy ? 'Copy Correction' : 'Accept'}
          </button>
        </div>
      )}
    </div>
  );
}
