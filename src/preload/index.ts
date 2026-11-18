import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from '../shared/types';
import type {
  AppConfig,
  CorrectionHistoryEntry,
  CorrectionPreview,
  CLIProviderName,
  ErrorLogEntry,
  UsageStats,
  LocalModelInfo,
  LocalModelVariant,
  BonsaiModelSize,
  BonsaiModelInfo,
  BonsaiServerStatus,
  WindowType,
  OpenAICompatiblePreset,
  StartupSetupStatus,
} from '../shared/types';

/**
 * Expose a safe API to the renderer via contextBridge.
 */
const api = {
  // ── Config ──
  getConfig: (): Promise<AppConfig> => ipcRenderer.invoke(IPC.GET_CONFIG),
  saveConfig: (config: AppConfig): Promise<{ success: boolean }> =>
    ipcRenderer.invoke(IPC.SAVE_CONFIG, config),

  // ── CLI Status ──
  getCLIStatus: (): Promise<Record<string, { found: boolean; path: string | null }>> =>
    ipcRenderer.invoke(IPC.GET_CLI_STATUS),
  hasApiKey: (profile: OpenAICompatiblePreset): Promise<boolean> =>
    ipcRenderer.invoke(IPC.HAS_API_KEY, profile),
  chooseCLIPath: (provider: CLIProviderName): Promise<string | null> =>
    ipcRenderer.invoke(IPC.CHOOSE_CLI_PATH, provider),
  saveApiKey: (apiKey: string, profile?: OpenAICompatiblePreset): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.SAVE_API_KEY, apiKey, profile),
  getApiModels: (profile?: OpenAICompatiblePreset): Promise<{ success: boolean; models: string[]; error?: string }> =>
    ipcRenderer.invoke(IPC.GET_API_MODELS, profile),

  // ── HUD events (from main → renderer) ──
  onHudShow: (callback: (message: string) => void) => {
    const listener = (_event: any, msg: string) => callback(msg);
    ipcRenderer.on(IPC.HUD_SHOW, listener);
    return () => ipcRenderer.removeListener(IPC.HUD_SHOW, listener);
  },
  onHudHide: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on(IPC.HUD_HIDE, listener);
    return () => ipcRenderer.removeListener(IPC.HUD_HIDE, listener);
  },

  // ── History ──
  getHistory: (): Promise<CorrectionHistoryEntry[]> =>
    ipcRenderer.invoke(IPC.GET_HISTORY),
  clearHistory: (): Promise<{ success: boolean }> =>
    ipcRenderer.invoke(IPC.CLEAR_HISTORY),
  exportHistory: (format: 'json' | 'csv'): Promise<{ success: boolean; path?: string }> =>
    ipcRenderer.invoke(IPC.EXPORT_HISTORY, format),

  acceptCorrection: (id: string): Promise<{ success: boolean }> =>
    ipcRenderer.invoke(IPC.ACCEPT_CORRECTION, id),
  rejectCorrection: (id: string): Promise<{ success: boolean }> =>
    ipcRenderer.invoke(IPC.REJECT_CORRECTION, id),

  // ── Local Model ──
  getLocalModelStatus: (): Promise<LocalModelInfo> =>
    ipcRenderer.invoke(IPC.GET_LOCAL_MODEL_STATUS),
  getInferenceDevice: (): Promise<{ device: string; runtime: string; label: string } | null> =>
    ipcRenderer.invoke(IPC.GET_INFERENCE_DEVICE),
  downloadModelVariant: (variant: LocalModelVariant): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.DOWNLOAD_MODEL_VARIANT, variant),
  onDownloadVariantProgress: (callback: (data: { variant: LocalModelVariant; progress: number }) => void) => {
    const listener = (_event: any, data: { variant: LocalModelVariant; progress: number }) => callback(data);
    ipcRenderer.on(IPC.DOWNLOAD_VARIANT_PROGRESS, listener);
    return () => ipcRenderer.removeListener(IPC.DOWNLOAD_VARIANT_PROGRESS, listener);
  },
  onDownloadVariantError: (callback: (data: { variant: LocalModelVariant; error: string }) => void) => {
    const listener = (_event: any, data: { variant: LocalModelVariant; error: string }) => callback(data);
    ipcRenderer.on(IPC.DOWNLOAD_VARIANT_ERROR, listener);
    return () => ipcRenderer.removeListener(IPC.DOWNLOAD_VARIANT_ERROR, listener);
  },

  // ── Bonsai Model ──
  getBonsaiStatus: (): Promise<{ models: BonsaiModelInfo[]; server: BonsaiServerStatus }> =>
    ipcRenderer.invoke(IPC.GET_BONSAI_STATUS),
  downloadBonsaiModel: (size: BonsaiModelSize): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.DOWNLOAD_BONSAI_MODEL, size),
  onDownloadBonsaiProgress: (callback: (data: { size: BonsaiModelSize; progress: number }) => void) => {
    const listener = (_event: any, data: { size: BonsaiModelSize; progress: number }) => callback(data);
    ipcRenderer.on(IPC.DOWNLOAD_BONSAI_PROGRESS, listener);
    return () => ipcRenderer.removeListener(IPC.DOWNLOAD_BONSAI_PROGRESS, listener);
  },
  onDownloadBonsaiError: (callback: (data: { size: BonsaiModelSize; error: string }) => void) => {
    const listener = (_event: any, data: { size: BonsaiModelSize; error: string }) => callback(data);
    ipcRenderer.on(IPC.DOWNLOAD_BONSAI_ERROR, listener);
    return () => ipcRenderer.removeListener(IPC.DOWNLOAD_BONSAI_ERROR, listener);
  },
  getStartupSetupStatus: (): Promise<StartupSetupStatus> =>
    ipcRenderer.invoke(IPC.GET_STARTUP_SETUP_STATUS),
  startLocalModelSetup: (): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.START_LOCAL_MODEL_SETUP),
  onStartupSetupStatus: (callback: (status: StartupSetupStatus) => void) => {
    const listener = (_event: any, status: StartupSetupStatus) => callback(status);
    ipcRenderer.on(IPC.STARTUP_SETUP_STATUS, listener);
    return () => ipcRenderer.removeListener(IPC.STARTUP_SETUP_STATUS, listener);
  },

  onShowCorrection: (callback: (preview: CorrectionPreview) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, preview: CorrectionPreview) => callback(preview);
    ipcRenderer.on(IPC.SHOW_CORRECTION, listener);
    return () => { ipcRenderer.removeListener(IPC.SHOW_CORRECTION, listener); };
  },
  previewReady: () => ipcRenderer.send(IPC.PREVIEW_READY),

  // ── Error Log ──
  getErrorLog: (): Promise<ErrorLogEntry[]> =>
    ipcRenderer.invoke(IPC.GET_ERROR_LOG),

  // ── System Prompt ──
  getSystemPrompt: (): Promise<{ prompt: string; defaultPrompt: string }> =>
    ipcRenderer.invoke(IPC.GET_SYSTEM_PROMPT),
  saveSystemPrompt: (prompt: string): Promise<{ success: boolean }> =>
    ipcRenderer.invoke(IPC.SAVE_SYSTEM_PROMPT, prompt),

  // ── Personal Dictionary ──
  getPersonalDictionary: (): Promise<string[]> =>
    ipcRenderer.invoke(IPC.GET_PERSONAL_DICTIONARY),
  savePersonalDictionary: (words: string[]): Promise<{ success: boolean }> =>
    ipcRenderer.invoke(IPC.SAVE_PERSONAL_DICTIONARY, words),

  // ── Usage Stats ──
  getUsageStats: (): Promise<UsageStats> =>
    ipcRenderer.invoke(IPC.GET_USAGE_STATS),

  // ── Suggestions (from main → renderer) ──
  onSuggestionsUpdate: (callback: (issues: any[]) => void) => {
    const listener = (_event: any, issues: any[]) => callback(issues);
    ipcRenderer.on(IPC.SUGGESTIONS_UPDATE, listener);
    return () => ipcRenderer.removeListener(IPC.SUGGESTIONS_UPDATE, listener);
  },
  applyFix: (index: number, suggestionIndex?: number) => {
    ipcRenderer.invoke(IPC.APPLY_FIX, index, suggestionIndex);
  },
  applyAllFixes: () => {
    ipcRenderer.invoke(IPC.APPLY_ALL_FIXES);
  },
  checkAccessibility: (): Promise<{ trusted: boolean }> =>
    ipcRenderer.invoke(IPC.CHECK_ACCESSIBILITY),

  // ── Inline Correction (for onboarding) ──
  correctInline: (text: string): Promise<{ success: boolean; text?: string; error?: string }> =>
    ipcRenderer.invoke(IPC.CORRECT_INLINE, text),

  // ── Explain Diff (for "Why?" tooltips) ──
  explainDiff: (id: string, original: string, corrected: string): Promise<{ success: boolean; explanation?: string }> =>
    ipcRenderer.invoke(IPC.EXPLAIN_DIFF, id, original, corrected),

  // ── Re-Correct (re-run correction on text from history) ──
  reCorrect: (id: string): Promise<{ success: boolean; text?: string; durationMs?: number; error?: string }> =>
    ipcRenderer.invoke(IPC.RE_CORRECT, id),

  // ── Dismiss Suggestion (rejection learning) ──
  dismissSuggestion: (index: number): Promise<{ success: boolean }> =>
    ipcRenderer.invoke(IPC.DISMISS_SUGGESTION, index),

  // ── Inference IPC (for hidden inference window) ──
  onInferenceCommand: (callback: (data: any) => void) => {
    const listener = (_event: any, data: any) => callback(data);
    ipcRenderer.on(IPC.INFERENCE_COMMAND, listener);
    return () => ipcRenderer.removeListener(IPC.INFERENCE_COMMAND, listener);
  },
  sendInferenceResult: (data: any) => {
    ipcRenderer.send(IPC.INFERENCE_RESULT, data);
  },

  // ── Platform & Window Controls ──
  platform: process.platform,
  windowControls: {
    close: () => ipcRenderer.send('window-close'),
    minimize: () => ipcRenderer.send('window-minimize'),
  },

  // ── Window info (passed as query param) ──
  getWindowType: (): WindowType => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('windowType') as WindowType) || 'settings';
  },
};

export type GhostEditAPI = typeof api;

contextBridge.exposeInMainWorld('ghostedit', api);
