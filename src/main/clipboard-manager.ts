import { app } from 'electron';
import * as path from 'node:path';

interface Selection {
  token: object;
  text: string;
  appName: string;
}

interface SelectionBinding {
  capture(): Selection;
  restoreFocus(token: object): boolean;
  apply(token: object, text: string, copy: boolean): void;
}

let binding: SelectionBinding | undefined;

function nativeSelection(): SelectionBinding {
  if (process.platform !== 'darwin') throw new Error('selection-unsupported');
  if (!binding) {
    const directory = app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'resources', 'bin', 'selection');
    binding = require(path.join(directory, 'ghostedit-selection.node')) as SelectionBinding;
  }
  return binding;
}

export function captureSelection(): Selection {
  const selection = nativeSelection().capture();
  if (!selection.text.trim()) throw new Error('selection-unavailable');
  return selection;
}

export async function applySelection(selection: Selection, text: string, copy: boolean): Promise<void> {
  const native = nativeSelection();
  if (!native.restoreFocus(selection.token)) throw new Error('selection-changed');
  await new Promise((resolve) => setTimeout(resolve, 100));
  native.apply(selection.token, text, copy);
}

export const selectionErrors: Readonly<Record<string, string>> = {
  'accessibility-denied': 'Enable GhostEdit in System Settings → Privacy & Security → Accessibility.',
  'selection-unsupported': 'Verified selection editing requires macOS.',
  'selection-unavailable': 'Select text in an editable field that supports macOS Accessibility.',
  'selection-changed': 'The original window, field or selection changed. Select the text and try again.',
  'selection-read-only': 'This field does not support Accessibility replacement. Use clipboard-only mode to copy a reviewed correction.',
  'replacement-failed': 'The target did not confirm replacement. Check the original field before trying again.',
  'clipboard-changed': 'The clipboard changed during review. Your newer clipboard contents were kept.',
  'clipboard-write-failed': 'macOS could not write the correction to the clipboard.',
};
