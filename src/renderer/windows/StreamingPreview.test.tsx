// @vitest-environment jsdom
import '../test-setup';
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import type { CorrectionPreview } from '../../shared/types';
import StreamingPreview from './StreamingPreview';

const review: CorrectionPreview = {
  id: 'review-session',
  original: 'Hello wrold',
  corrected: 'Hello world',
  copy: false,
};
let showCorrection: (preview: CorrectionPreview) => void;

beforeEach(() => {
  vi.clearAllMocks();
  window.ghostedit.onShowCorrection = vi.fn((callback) => {
    showCorrection = callback;
    return () => {};
  });
});

describe('StreamingPreview', () => {
  it('announces readiness after registering the review listener', () => {
    const calls: string[] = [];
    window.ghostedit.onShowCorrection = vi.fn(() => {
      calls.push('listener');
      return () => {};
    });
    window.ghostedit.previewReady = vi.fn(() => { calls.push('ready'); }) as typeof window.ghostedit.previewReady;
    render(<StreamingPreview />);
    expect(calls).toEqual(['listener', 'ready']);
    expect(screen.getByText('Waiting...')).toBeInTheDocument();
  });

  it('shows original and corrected sides without automatically accepting', () => {
    vi.useFakeTimers();
    try {
      render(<StreamingPreview />);
      act(() => showCorrection(review));
      expect(screen.getByText('Original')).toBeInTheDocument();
      expect(screen.getByText('Corrected')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Accept' })).toBeInTheDocument();
      fireEvent.keyDown(screen.getByText('Review Correction'), { key: 'Enter' });
      act(() => vi.advanceTimersByTime(31000));
      expect(window.ghostedit.acceptCorrection).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('accepts through the current review ID and never supplies replacement text', async () => {
    render(<StreamingPreview />);
    act(() => showCorrection(review));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Accept' })));
    expect(window.ghostedit.acceptCorrection).toHaveBeenCalledExactlyOnceWith(review.id);
  });

  it('rejects through the current review ID', async () => {
    render(<StreamingPreview />);
    act(() => showCorrection(review));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Reject' })));
    expect(window.ghostedit.rejectCorrection).toHaveBeenCalledExactlyOnceWith(review.id);
  });

  it('requires an explicit copy action in clipboard-only mode', async () => {
    render(<StreamingPreview />);
    act(() => showCorrection({ ...review, copy: true }));
    expect(window.ghostedit.acceptCorrection).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy Correction' })));
    expect(window.ghostedit.acceptCorrection).toHaveBeenCalledExactlyOnceWith(review.id);
  });
});
