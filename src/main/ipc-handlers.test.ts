import { describe, it, expect, vi, beforeEach } from 'vitest';

// Collect registered handlers
const handlers: Record<string, Function> = {};
const mockEmit = vi.fn();
const mockDownloadBonsaiModel = vi.fn();

// Mock electron
vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: Function) => {
      handlers[channel] = handler;
    }),
    emit: (...args: any[]) => mockEmit(...args),
  },
}));

// Mock dependencies
const mockConfigLoad = vi.fn(() => ({ localModelVariant: 'q4f16' }));
const mockConfigSave = vi.fn();

vi.mock('./config-manager', () => ({
  configManager: {
    load: () => mockConfigLoad(),
    save: (config: any) => mockConfigSave(config),
  },
}));

vi.mock('./correction-dispatcher', () => ({
  correctText: vi.fn(),
}));

const mockGetLocalModelStatus = vi.fn();
const mockInvalidatePipeline = vi.fn();
const mockDownloadVariant = vi.fn();

vi.mock('./local-model-runner', () => ({
  getLocalModelStatus: () => mockGetLocalModelStatus(),
  invalidatePipeline: () => mockInvalidatePipeline(),
  downloadVariant: (variant: any, onProgress: any) => mockDownloadVariant(variant, onProgress),
}));

vi.mock('./history-store', () => ({
  loadHistory: vi.fn(() => []),
  clearHistory: vi.fn(),
}));

vi.mock('./cli-arguments', () => ({
  resolveCLIPath: vi.fn(),
}));

vi.mock('./bonsai-model-manager', () => ({
  scanBonsaiModels: vi.fn(() => []),
  downloadBonsaiModel: (...args: any[]) => mockDownloadBonsaiModel(...args),
}));

vi.mock('./llama-server-manager', () => ({
  getLlamaServerStatus: vi.fn(() => ({ running: false, port: null, healthy: false, modelSize: null })),
  stopLlamaServer: vi.fn(() => Promise.resolve()),
}));

import { registerIPCHandlers } from './ipc-handlers';
import { secureWindow } from './window-security';
import { IPC, type WindowType } from '../shared/types';

beforeEach(() => {
  vi.clearAllMocks();
  mockDownloadBonsaiModel.mockReset();
  Object.keys(handlers).forEach((k) => delete handlers[k]);
  mockConfigLoad.mockReturnValue({ localModelVariant: 'q4f16', localModelEngine: 'bonsai', bonsaiModelSize: '1.7b' } as any);
  registerIPCHandlers((id) => id === 'active' ? { id, original: 'original', corrected: 'corrected', copy: false } : undefined);
});

function createMockEvent(destroyed = false, role: WindowType = 'settings') {
  const url = `file:///bundle/index.html?windowType=${role}`;
  const mainFrame = { url };
  const sender = {
    mainFrame,
    send: vi.fn(),
    isDestroyed: vi.fn(() => destroyed),
    setWindowOpenHandler: vi.fn(),
    on: vi.fn(),
  };
  secureWindow({ webContents: sender } as unknown as Electron.BrowserWindow, role, url);
  return { sender, senderFrame: mainFrame };
}

describe('GET_LOCAL_MODEL_STATUS handler', () => {
  it('returns combined model status with engine info', async () => {
    mockGetLocalModelStatus.mockReturnValue({ ready: true, activeVariant: 'q4f16', variants: [] });

    const result = await handlers[IPC.GET_LOCAL_MODEL_STATUS](createMockEvent());

    expect(result.engine).toBe('bonsai');
    expect(result.t5).toEqual({ ready: true, activeVariant: 'q4f16', variants: [] });
    expect(result.bonsai).toBeDefined();
    expect(result.bonsai.models).toEqual([]);
  });
});

describe('DOWNLOAD_BONSAI_MODEL handler', () => {
  it('forwards model download progress to the renderer', async () => {
    mockDownloadBonsaiModel.mockImplementation(async (_size, onProgress) => onProgress(42));
    const event = createMockEvent();

    const result = await handlers[IPC.DOWNLOAD_BONSAI_MODEL](event, '4b');

    expect(result).toEqual({ success: true });
    expect(event.sender.send).toHaveBeenCalledWith(IPC.DOWNLOAD_BONSAI_PROGRESS, { size: '4b', progress: 42 });
  });
});

describe('SAVE_CONFIG handler', () => {
  it('invalidates pipeline when localModelVariant changes', async () => {
    mockConfigLoad.mockReturnValue({ localModelVariant: 'q4f16' });

    await handlers[IPC.SAVE_CONFIG](createMockEvent(), { localModelVariant: 'fp16' });

    expect(mockInvalidatePipeline).toHaveBeenCalledTimes(1);
    expect(mockConfigSave).toHaveBeenCalledWith(expect.objectContaining({ localModelVariant: 'fp16' }));
  });

  it('does not invalidate pipeline when localModelVariant stays the same', async () => {
    mockConfigLoad.mockReturnValue({ localModelVariant: 'q4f16' });

    await handlers[IPC.SAVE_CONFIG](createMockEvent(), { localModelVariant: 'q4f16' });

    expect(mockInvalidatePipeline).not.toHaveBeenCalled();
  });

  it('emits config-changed event after saving', async () => {
    mockConfigLoad.mockReturnValue({ localModelVariant: 'q4f16' });

    await handlers[IPC.SAVE_CONFIG](createMockEvent(), { localModelVariant: 'q4f16' });

    expect(mockEmit).toHaveBeenCalledWith('config-changed');
  });
});

describe('DOWNLOAD_MODEL_VARIANT handler', () => {
  it('calls downloadVariant and returns success', async () => {
    mockDownloadVariant.mockResolvedValue(undefined);
    const event = createMockEvent(false);

    const result = await handlers[IPC.DOWNLOAD_MODEL_VARIANT](event, 'int8');

    expect(mockDownloadVariant).toHaveBeenCalledWith('int8', expect.any(Function));
    expect(result).toEqual({ success: true });
  });

  it('sends progress events to renderer', async () => {
    mockDownloadVariant.mockImplementation(async (_variant: string, onProgress: Function) => {
      onProgress(50);
      onProgress(100);
    });
    const event = createMockEvent(false);

    await handlers[IPC.DOWNLOAD_MODEL_VARIANT](event, 'fp16');

    expect(event.sender.send).toHaveBeenCalledWith(IPC.DOWNLOAD_VARIANT_PROGRESS, { variant: 'fp16', progress: 50 });
    expect(event.sender.send).toHaveBeenCalledWith(IPC.DOWNLOAD_VARIANT_PROGRESS, { variant: 'fp16', progress: 100 });
  });

  it('does not send progress when sender is destroyed', async () => {
    mockDownloadVariant.mockImplementation(async (_variant: string, onProgress: Function) => {
      onProgress(50);
    });
    const event = createMockEvent();
    event.sender.isDestroyed.mockReturnValueOnce(false).mockReturnValue(true);

    await handlers[IPC.DOWNLOAD_MODEL_VARIANT](event, 'fp16');

    expect(event.sender.send).not.toHaveBeenCalled();
  });

  it('returns error on failure', async () => {
    mockDownloadVariant.mockRejectedValue(new Error('download failed'));
    const event = createMockEvent(false);

    const result = await handlers[IPC.DOWNLOAD_MODEL_VARIANT](event, 'fp32');

    expect(result).toEqual({ success: false, error: 'Model download failed.' });
  });
});

describe('IPC sender and payload validation', () => {
  it('denies other windows, subframes and navigated top frames', () => {
    const event = createMockEvent();
    expect(() => handlers[IPC.HAS_API_KEY](createMockEvent(false, 'history'), 'openai')).toThrow('IPC sender denied');
    expect(() => handlers[IPC.HAS_API_KEY]({ ...event, senderFrame: { ...event.senderFrame } }, 'openai')).toThrow('IPC sender denied');
    event.senderFrame.url = 'https://example.invalid/';
    expect(() => handlers[IPC.HAS_API_KEY](event, 'openai')).toThrow('IPC sender denied');
  });

  it('rejects an unknown credential profile and an unapproved CLI path', async () => {
    const event = createMockEvent();
    expect(() => handlers[IPC.HAS_API_KEY](event, '../../outside')).toThrow('Invalid API profile');
    await expect(handlers[IPC.SAVE_CONFIG](event, { claudePath: '/tmp/claude' })).rejects.toThrow('Choose File');
  });

  it('normalizes inherited automatic edits and monitoring preferences', async () => {
    await handlers[IPC.SAVE_CONFIG](createMockEvent(), {
      diffPreviewMode: 'none', autoPasteDelaySeconds: 5, monitoringEnabled: true,
    });
    expect(mockConfigSave).toHaveBeenCalledWith(expect.objectContaining({
      diffPreviewMode: 'interactive', autoPasteDelaySeconds: 0, monitoringEnabled: false,
    }));
  });
});

describe('CORRECT_INLINE handler', () => {
  it('uses the selected API provider instead of forcing local Bonsai', async () => {
    const { correctText } = await import('./correction-dispatcher');
    mockConfigLoad.mockReturnValue({
      provider: 'openai-compatible',
      apiPreset: 'gemini',
      apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      apiModel: 'gemini-2.5-flash',
      model: 'gemini-2.5-flash',
      localModelEngine: 'bonsai',
      bonsaiModelSize: '1.7b',
    } as any);
    vi.mocked(correctText).mockResolvedValue({ text: 'corrected through Gemini', durationMs: 10 });

    const result = await handlers[IPC.CORRECT_INLINE](createMockEvent(), 'input text');

    expect(correctText).toHaveBeenCalledWith(expect.any(String), 'input text', expect.objectContaining({
      provider: 'openai-compatible',
      apiPreset: 'gemini',
      model: 'gemini-2.5-flash',
    }));
    expect(result).toEqual({ success: true, text: 'corrected through Gemini' });
  });
});

describe('EXPLAIN_DIFF handler', () => {
  it('keeps the OpenAI-compatible provider and API model selected', async () => {
    const { correctText } = await import('./correction-dispatcher');
    mockConfigLoad.mockReturnValue({
      provider: 'openai-compatible',
      apiPreset: 'openai',
      apiBaseUrl: 'https://api.example.test/v1',
      apiModel: 'api-model',
      cliProvider: 'claude',
      cliModel: 'sonnet',
      localModelEngine: 'bonsai',
      bonsaiModelSize: '1.7b',
    } as any);
    vi.mocked(correctText).mockResolvedValue({ text: 'Grammar correction', durationMs: 10 });

    const result = await handlers[IPC.EXPLAIN_DIFF](createMockEvent(false, 'streaming-preview'), 'active', 'original', 'corrected');

    expect(correctText).toHaveBeenCalledWith(expect.any(String), '', expect.objectContaining({
      provider: 'openai-compatible',
      apiModel: 'api-model',
      model: 'api-model',
    }));
    expect(result).toEqual({ success: true, explanation: 'Grammar correction' });
  });
});
