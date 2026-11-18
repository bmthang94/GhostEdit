import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { app, BrowserWindow, ipcMain, screen, Notification, net, protocol, session } from 'electron';
import { configManager } from './config-manager';
import { createTray, updateMenu, destroyTray, setTrayState } from './tray-manager';
import { registerGlobalShortcuts, refreshGlobalShortcuts, unregisterAll } from './global-shortcuts';
import { registerIPCHandlers } from './ipc-handlers';
import { correctText } from './correction-dispatcher';
import { getProviderShortcutTarget } from './provider-shortcut';
import { preWarmModel } from './local-model-runner';
import { ensureLlamaServer, shutdownLlamaServer } from './llama-server-manager';
import { protectTokens, restoreTokens, placeholdersAreIntact, getPlaceholderRanges, getOriginalTokenRanges, stripLeakedPlaceholders } from './token-preservation';
import { dictionaryPrePass, dictionaryPolish } from './dictionary-checker';
import { appendHistory, updateStreak, getTodayStats } from './history-store';
import { applySelection, captureSelection, selectionErrors } from './clipboard-manager';
import { isTrustedSender, requireSender, secureWindow } from './window-security';
import { getCached, putCache, clearCache } from './correction-cache';
import { TONE_PROMPTS } from '../shared/constants';
import type { ProviderName } from '../shared/types';
import { IPC, type WindowType, type CorrectionHistoryEntry, type CorrectionPreview, type StartupSetupStatus } from '../shared/types';
import { errorToUserInfo } from './error-messages';
import { clearDeviceCache } from './device-selector';
import { playErrorSound } from './sound-manager';
import { appendError } from './error-log';

protocol.registerSchemesAsPrivileged([{
  scheme: 'ghostedit',
  privileges: { standard: true, secure: true, supportFetchAPI: true },
}]);

// ── Single Instance Lock ──
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    openWindow('settings');
  });
}

// ── Window Management ──
const windows = new Map<WindowType, BrowserWindow>();
const previewReadyWebContents = new Set<number>();
const previewReadyWaiters = new Map<number, () => void>();
let startupSetupStatus: StartupSetupStatus = {
  active: false,
  stage: 'ready',
  progress: null,
  message: 'Ready',
};
let startupSetupPromise: Promise<void> | null = null;

function publishStartupSetupStatus(status: StartupSetupStatus): void {
  startupSetupStatus = status;
  for (const win of windows.values()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.STARTUP_SETUP_STATUS, status);
  }
}

function runStartupSetup(): Promise<void> {
  if (startupSetupPromise) return startupSetupPromise;
  startupSetupPromise = (async () => {
    const config = configManager.load();
    publishStartupSetupStatus({ active: true, stage: 'checking', progress: null, message: 'Verifying the local model files' });
    try {
      await ensureLlamaServer(config.bonsaiModelSize, ({ stage, progress }) => {
        const messages = {
          server: progress === null ? 'Checking the bundled llama.cpp server' : 'Using the bundled llama.cpp server',
          model: progress === null ? 'Checking and downloading the Bonsai model' : 'Downloading the Bonsai model',
          starting: 'Starting the local model server',
        };
        publishStartupSetupStatus({ active: true, stage, progress, message: messages[stage] });
      });
      publishStartupSetupStatus({ active: false, stage: 'ready', progress: 100, message: 'Setup complete' });
    } catch (error) {
      publishStartupSetupStatus({
        active: true,
        stage: 'error',
        progress: null,
        message: 'Could not finish downloading the local model',
        error: (error as Error).message,
      });
    }
  })().finally(() => {
    startupSetupPromise = null;
  });
  return startupSetupPromise;
}

ipcMain.on(IPC.PREVIEW_READY, (event) => {
  if (!isTrustedSender(event, 'streaming-preview')) return;
  const webContentsId = event.sender.id;
  previewReadyWebContents.add(webContentsId);
  previewReadyWaiters.get(webContentsId)?.();
  event.sender.once('destroyed', () => previewReadyWebContents.delete(webContentsId));
});

function waitForPreviewReady(win: BrowserWindow): Promise<void> {
  const contents = win.webContents;
  const webContentsId = contents.id;
  if (previewReadyWebContents.has(webContentsId)) return Promise.resolve();

  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => finish(new Error('Preview renderer did not become ready')), 10000);
    const onDestroyed = () => finish(new Error('Preview window was closed before becoming ready'));
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      previewReadyWaiters.delete(webContentsId);
      contents.removeListener('destroyed', onDestroyed);
      if (error) reject(error);
      else resolve();
    };

    previewReadyWaiters.set(webContentsId, () => finish());
    contents.once('destroyed', onDestroyed);
  });
}

function getPreloadPath(): string {
  return path.join(__dirname, '../preload/index.cjs');
}

function getRendererURL(windowType: WindowType): string {
  const url = MAIN_WINDOW_VITE_DEV_SERVER_URL
    ? new URL(MAIN_WINDOW_VITE_DEV_SERVER_URL)
    : new URL('ghostedit://renderer/index.html');
  url.searchParams.set('windowType', windowType);
  return url.href;
}

function registerRendererProtocol(): void {
  const directory = path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}`);
  protocol.handle('ghostedit', (request) => {
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.host !== 'renderer' ||
        (url.pathname !== '/index.html' && !/^\/assets\/[a-zA-Z0-9_.-]+$/.test(url.pathname))) {
      return new Response(null, { status: 404 });
    }
    return net.fetch(pathToFileURL(path.join(directory, url.pathname.slice(1))).href);
  });
}

function openWindow(type: WindowType): BrowserWindow {
  const existing = windows.get(type);
  if (existing && !existing.isDestroyed()) {
    existing.show();
    existing.focus();
    return existing;
  }

  const sizeMap: Record<WindowType, { width: number; height: number }> = {
    settings: { width: 680, height: 520 },
    history: { width: 700, height: 500 },
    hud: { width: 300, height: 80 },
    'streaming-preview': { width: 700, height: 400 },
    'suggestions': { width: 320, height: 300 },
  };

  const size = sizeMap[type];
  const isHud = type === 'hud';
  const isPreview = type === 'streaming-preview';

  const win = new BrowserWindow({
    width: size.width,
    height: size.height,
    show: false,
    frame: !isHud && !isPreview,
    transparent: isHud || isPreview,
    alwaysOnTop: isHud || isPreview,
    skipTaskbar: isHud,
    focusable: !isHud,
    resizable: !isHud,
    hasShadow: !isHud,
    ...(isHud || isPreview ? {} : { titleBarStyle: 'hiddenInset' as const }),
    ...(process.platform === 'darwin' && !isHud && !isPreview ? { vibrancy: 'under-window' as const } : {}),
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: isHud ? false : undefined,
    },
  });

  const url = getRendererURL(type);
  secureWindow(win, type, url);
  win.loadURL(url).catch((err) => {
    console.error(`[GhostEdit] Failed to load window "${type}":`, err.message);
  });

  win.once('ready-to-show', () => {
    if (isHud) {
      // HUD window is shown/positioned by showHUD()
    } else {
      win.show();
    }
  });

  win.on('closed', () => {
    windows.delete(type);
  });

  windows.set(type, win);
  return win;
}

// ── Pooled HUD Window ──
let hudWindow: BrowserWindow | null = null;

function getOrCreateHUD(): BrowserWindow {
  if (hudWindow && !hudWindow.isDestroyed()) return hudWindow;
  // Create a pooled HUD (not tracked in `windows` map, never destroyed until app quits)
  const win = new BrowserWindow({
    width: 300,
    height: 80,
    show: false,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    resizable: false,
    hasShadow: false,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  const url = getRendererURL('hud');
  secureWindow(win, 'hud', url);
  win.loadURL(url).catch((err) => {
    console.error('[GhostEdit] Failed to load HUD:', err.message);
  });

  hudWindow = win;
  return win;
}

// ── HUD Overlay ──
let hudShowTimeout: ReturnType<typeof setTimeout> | null = null;
let hudCloseTimeout: ReturnType<typeof setTimeout> | null = null;

function showHUD(message: string, durationMs = 2000): void {
  if (hudShowTimeout) clearTimeout(hudShowTimeout);
  if (hudCloseTimeout) clearTimeout(hudCloseTimeout);

  const hud = getOrCreateHUD();

  // Position near top-center of the active display
  const point = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(point);
  const { x, y, width, height } = display.workArea;
  hud.setPosition(
    Math.round(x + width / 2 - 150),
    Math.round(y + height * 0.15),
  );

  const sendAndShow = () => {
    hud.webContents.send(IPC.HUD_SHOW, message);
    if (!hud.isVisible()) hud.showInactive();
  };

  if (hud.webContents.isLoading()) {
    hud.webContents.once('did-finish-load', sendAndShow);
  } else {
    sendAndShow();
  }

  hudShowTimeout = setTimeout(() => {
    if (hud && !hud.isDestroyed()) {
      hud.webContents.send(IPC.HUD_HIDE);
      hudCloseTimeout = setTimeout(() => {
        if (hud && !hud.isDestroyed()) {
          hud.close();
          hudWindow = null;
        }
      }, 300);
    }
    hudShowTimeout = null;
  }, durationMs);
}

function hideHUD(): void {
  if (hudShowTimeout) clearTimeout(hudShowTimeout);
  if (hudCloseTimeout) clearTimeout(hudCloseTimeout);
  if (hudWindow && !hudWindow.isDestroyed()) {
    hudWindow.close();
    hudWindow = null;
  }
}

// ── Streak Tracking ──

function recordStreak(): void {
  const config = configManager.load();
  const { streakDates } = updateStreak(config.streakDates ?? []);
  configManager.save({ ...config, streakDates });
}

// ── Recent Corrections Ring Buffer (Feature 5) ──
const MAX_RECENT = 5;
const recentCorrections: Array<{ original: string; corrected: string; timestamp: number }> = [];

function pushRecentCorrection(original: string, corrected: string): void {
  recentCorrections.unshift({ original, corrected, timestamp: Date.now() });
  if (recentCorrections.length > MAX_RECENT) recentCorrections.length = MAX_RECENT;
}

export function getRecentCorrections(): Array<{ original: string; corrected: string; timestamp: number }> {
  return recentCorrections;
}

// ── Core Correction Pipeline ──
let correcting = false;
let pendingPreviewDecision: {
  preview: CorrectionPreview;
  win: BrowserWindow;
  resolve: (accepted: boolean) => void;
} | null = null;

async function performCorrection(providerOverride?: ProviderName, modelOverride?: string): Promise<void> {
  if (correcting) return;
  correcting = true;
  setTrayState('processing');

  const config = configManager.load();
  const effectiveConfig = providerOverride
    ? { ...config, provider: providerOverride, model: modelOverride ?? (providerOverride === 'local' ? (config.localModelEngine === 'bonsai' ? `bonsai-${config.bonsaiModelSize}` : 't5-grammar') : providerOverride === 'openai-compatible' ? config.apiModel : config.model) }
    : config;
  const startTime = Date.now();
  try {
    const selection = captureSelection();
    const selectedText = selection.text;
    showHUD('Working...');

    let systemPrompt = configManager.loadSystemPrompt();
    const currentApp = selection.appName;
    const effectiveTone = (currentApp && config.appToneOverrides[currentApp])
      ? config.appToneOverrides[currentApp]
      : config.tonePreset;
    const tonePrompt = TONE_PROMPTS[effectiveTone];
    if (tonePrompt) {
      systemPrompt = tonePrompt;
    }
    if (config.language && config.language !== 'auto') {
      systemPrompt += `\n\nRespond in ${config.language}.`;
    }

    // 4. Token preservation
    const protection = protectTokens(selectedText);

    // 4b. Dictionary pre-pass (fix obvious spelling/grammar before model)
    const placeholderRanges = getPlaceholderRanges(protection.protectedText, protection.tokens);
    const prePassResult = await dictionaryPrePass(protection.protectedText, placeholderRanges);
    const prePassText = prePassResult.text;

    // 5. Check correction cache (using pre-passed text)
    const cached = getCached(prePassText, effectiveConfig.provider, effectiveConfig.model, config.tonePreset, config.language);

    // 6. Run correction (shared logic for both paths)
    let correctedText: string;

    if (cached) {
      correctedText = cached.text;
      if (protection.hasProtectedTokens) {
        if (placeholdersAreIntact(cached.text, protection.tokens)) {
          correctedText = restoreTokens(cached.text, protection.tokens);
        } else {
          throw new Error('protected-tokens-changed');
        }
      }
    } else {
      const result = await correctText(systemPrompt, prePassText, effectiveConfig);
      if (protection.hasProtectedTokens) {
        if (placeholdersAreIntact(result.text, protection.tokens)) {
          correctedText = restoreTokens(result.text, protection.tokens);
        } else {
          throw new Error('protected-tokens-changed');
        }
      } else {
        correctedText = result.text;
      }

      putCache(prePassText, effectiveConfig.provider, effectiveConfig.model, config.tonePreset, config.language, result);
      const polishRanges = protection.hasProtectedTokens
        ? getOriginalTokenRanges(correctedText, protection.tokens) : [];
      const polished = await dictionaryPolish(correctedText, polishRanges);
      correctedText = polished.text;
    }

    correctedText = stripLeakedPlaceholders(correctedText);

    if (!correctedText.trim() || correctedText.length > 32000 || correctedText.includes('\0')) {
      throw new Error('invalid-correction');
    }

    hideHUD();
    if (correctedText === selectedText) {
      showHUD('Looks good');
      return;
    }

    const previewWin = openWindow('streaming-preview');
    try {
      await waitForPreviewReady(previewWin);
      const id = randomUUID();
      const accepted = await new Promise<boolean>((resolve) => {
        const preview = { id, original: selectedText, corrected: correctedText, copy: config.clipboardOnlyMode };
        pendingPreviewDecision = { preview, win: previewWin, resolve };
        previewWin.once('closed', () => resolve(false));
        previewWin.webContents.send(IPC.SHOW_CORRECTION, preview);
      });
      pendingPreviewDecision = null;
      if (!accepted) return;
    } finally {
      pendingPreviewDecision = null;
      if (!previewWin.isDestroyed()) previewWin.close();
    }

    await applySelection(selection, correctedText, config.clipboardOnlyMode);
    const message = config.clipboardOnlyMode ? 'Correction copied.' : 'Correction applied.';
    pushRecentCorrection(selectedText, correctedText);
    if (config.notifyOnSuccess) new Notification({ title: 'GhostEdit', body: message }).show();

    const entry: CorrectionHistoryEntry = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      originalText: selectedText,
      generatedText: correctedText,
      provider: effectiveConfig.provider,
      model: effectiveConfig.model,
      durationMilliseconds: Date.now() - startTime,
      succeeded: true,
    };
    appendHistory(entry, config.historyLimit);
    recordStreak();
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    const message = Object.hasOwn(selectionErrors, code) ? selectionErrors[code]
      : code === 'protected-tokens-changed' ? 'The provider changed protected text. Select the text and try again.'
      : code === 'invalid-correction' ? 'The provider returned an unusable correction.'
      : typeof err === 'object' && err !== null && 'type' in err
        ? errorToUserInfo(err, false).message
        : 'Correction failed. Check the provider and try again.';
    showHUD(message, 5000);
    if (config.soundFeedbackEnabled) playErrorSound();
    appendError(message, effectiveConfig.provider);
  } finally {
    setTrayState('idle');
    correcting = false;
  }
}

// ── App Lifecycle ──

// Hide dock icon on macOS (tray-only app)
if (process.platform === 'darwin') {
  app.dock?.hide();
}

app.whenReady().then(() => {
  const { electron, chrome, node } = process.versions;
  console.log(`[GhostEdit] Ready on ${process.platform}/${process.arch} with Electron ${electron}, Chromium ${chrome} and Node ${node}`);

  configManager.ensureDefaults();
  registerRendererProtocol();

  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);

  registerIPCHandlers((id) => {
    const pending = pendingPreviewDecision;
    return pending && pending.preview.id === id ? pending.preview : undefined;
  });

  ipcMain.handle(IPC.GET_STARTUP_SETUP_STATUS, (event) => {
    requireSender(event, 'settings');
    return startupSetupStatus;
  });
  ipcMain.handle(IPC.START_LOCAL_MODEL_SETUP, async (event) => {
    requireSender(event, 'settings');
    await runStartupSetup();
    return { success: startupSetupStatus.stage === 'ready' };
  });

  // Cross-platform window controls (for non-macOS title bar buttons)
  ipcMain.on('window-close', (event) => {
    if (isTrustedSender(event, 'settings', 'history')) BrowserWindow.fromWebContents(event.sender)?.close();
  });
  ipcMain.on('window-minimize', (event) => {
    if (isTrustedSender(event, 'settings', 'history')) BrowserWindow.fromWebContents(event.sender)?.minimize();
  });

  const decideCorrection = (event: Electron.IpcMainInvokeEvent, id: unknown, accepted: boolean) => {
    requireSender(event, 'streaming-preview');
    const pending = pendingPreviewDecision;
    if (!pending || id !== pending.preview.id || event.sender !== pending.win.webContents || !pending.win.isFocused()) {
      return { success: false };
    }
    pendingPreviewDecision = null;
    pending.resolve(accepted);
    return { success: true };
  };
  ipcMain.handle(IPC.ACCEPT_CORRECTION, (event, id) => decideCorrection(event, id, true));
  ipcMain.handle(IPC.REJECT_CORRECTION, (event, id) => decideCorrection(event, id, false));

  const trayCallbacks = {
    onCorrectLocal: () => performCorrection('local'),
    onCorrectCLI: () => {
      const c = configManager.load();
      performCorrection(c.cliProvider, c.cliModel);
    },
    onCorrectAPI: () => {
      const c = configManager.load();
      performCorrection('openai-compatible', c.apiModel);
    },
    onOpenSettings: () => openWindow('settings'),
    onOpenHistory: () => openWindow('history'),
    getRecentCorrections: () => recentCorrections,
  };

  const onCorrectConfiguredProvider = () => {
    const target = getProviderShortcutTarget(configManager.load());
    performCorrection(target.provider, target.model);
  };

  // Create tray
  createTray(trayCallbacks);

  // Register global hotkeys
  registerGlobalShortcuts(
    () => performCorrection('local'),
    undefined,
    undefined,
    onCorrectConfiguredProvider,
  );

  // Pre-warm the local model in the background (Feature 7: faster cold start)
  setTimeout(() => {
    const cfg = configManager.load();
    if (!cfg.firstRunComplete) return;
    if (cfg.provider !== 'local') return;
    if (cfg.provider === 'local' && cfg.localModelEngine === 'bonsai') {
      void runStartupSetup().catch((err) => {
        console.warn('[GhostEdit] Bonsai pre-warm failed:', err.message);
      });
    } else {
      preWarmModel();
    }
  }, 3000);

  // Refresh tray/hotkey when config changes
  ipcMain.on('config-changed', () => {
    configManager.invalidateCache();
    clearCache(); // Invalidate correction cache on config change
    clearDeviceCache(); // Re-probe device on next correction if model variant changed

    // Wire up launch at login
    const updatedConfig = configManager.load();
    if (['darwin', 'win32'].includes(process.platform) &&
        app.getLoginItemSettings().openAtLogin !== updatedConfig.launchAtLogin) {
      app.setLoginItemSettings({ openAtLogin: updatedConfig.launchAtLogin });
    }

    updateMenu(trayCallbacks);
    refreshGlobalShortcuts(
      () => performCorrection('local'),
      undefined,
      undefined,
      onCorrectConfiguredProvider,
    );

  });

  // Apply launch at login setting
  const config = configManager.load();
  if (['darwin', 'win32'].includes(process.platform) &&
      app.getLoginItemSettings().openAtLogin !== config.launchAtLogin) {
    app.setLoginItemSettings({ openAtLogin: config.launchAtLogin });
  }

  // ── Daily Digest Notification ──
  let digestShownDate = '';

  setInterval(() => {
    const cfg = configManager.load();
    if (!cfg.dailyDigestEnabled) return;

    const todayStr = new Date().toISOString().split('T')[0];
    if (digestShownDate === todayStr) return;

    const stats = getTodayStats();
    if (stats.count === 0) return;

    const body = `Today: ${stats.count} correction${stats.count === 1 ? '' : 's'}. ${stats.successRate}% success rate.`;
    new Notification({ title: 'GhostEdit Daily Digest', body }).show();
    digestShownDate = todayStr;
  }, 60 * 60 * 1000); // Check every hour

  // Only open settings on first run (lazy settings)
  if (!config.firstRunComplete) {
    openWindow('settings');
  }

  console.log('[GhostEdit] Startup complete');
}).catch((err) => {
  console.error('[GhostEdit] Fatal error:', err);
});

process.once('SIGTERM', () => app.quit());

app.on('will-quit', () => {
  unregisterAll();
  destroyTray();
  shutdownLlamaServer();
});

app.on('window-all-closed', () => {
  // Don't quit — tray app stays running
});

// Vite HMR declarations
declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string | undefined;
declare const MAIN_WINDOW_VITE_NAME: string;
