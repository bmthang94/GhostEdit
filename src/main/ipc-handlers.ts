import { BrowserWindow, ipcMain, dialog, type IpcMainInvokeEvent } from 'electron';
import * as fs from 'node:fs';
import { IPC, type CLIProviderName, type CorrectionPreview, type LocalModelVariant, type BonsaiModelSize, type WindowType } from '../shared/types';
import { configManager } from './config-manager';
import { hasApiKey, loadApiKey, saveApiKey } from './api-key-store';
import { getApiProfileConfig } from '../shared/constants';
import { listApiModels } from './openai-compatible-runner';
import { correctText } from './correction-dispatcher';
import { getLocalModelStatus, invalidatePipeline, downloadVariant } from './local-model-runner';
import { scanBonsaiModels, downloadBonsaiModel } from './bonsai-model-manager';
import { getLlamaServerStatus, stopLlamaServer } from './llama-server-manager';
import { loadHistory, clearHistory, computeUsageStats } from './history-store';
import { resolveCLIPath } from './cli-arguments';
import { BONSAI_MODELS, CLI_PROVIDERS, DEFAULT_SYSTEM_PROMPT, BONSAI_DEFAULT_SYSTEM_PROMPT, MODEL_VARIANTS } from '../shared/constants';
import { getCachedDevice } from './device-selector';
import { getErrors } from './error-log';
import { reloadPersonalDictionary } from './dictionary-checker';

import { apiOrigin } from './api-origin';
import { apiProfile, boundedString, stringList, validateConfig } from './config-validation';
import { requireSender, isTrustedSender } from './window-security';
import { errorToUserMessage } from './error-messages';

function handle(
  channel: string,
  role: WindowType,
  handler: (event: IpcMainInvokeEvent, ...args: any[]) => unknown,
): void {
  ipcMain.handle(channel, (event, ...args) => {
    requireSender(event, role);
    return handler(event, ...args);
  });
}

/**
 * Register all IPC handlers for renderer ↔ main communication.
 */
export function registerIPCHandlers(previewForId: (id: unknown) => CorrectionPreview | undefined): void {
  // ── Config ──
  handle(IPC.GET_CONFIG, 'settings', () => {
    return configManager.load();
  });

  handle(IPC.SAVE_CONFIG, 'settings', async (_event, input: unknown) => {
    const previous = configManager.load();
    const config = validateConfig(input);
    for (const { configPathKey } of Object.values(CLI_PROVIDERS)) {
      const proposed = config[configPathKey];
      if (proposed && proposed !== previous[configPathKey]) throw new Error('Use Choose File to change the CLI executable.');
    }
    configManager.save(config);
    if (previous.localModelVariant !== config.localModelVariant) {
      invalidatePipeline();
    }
    // Stop llama-server when switching away from bonsai or changing model size
    if (
      (previous.localModelEngine === 'bonsai' && config.localModelEngine !== 'bonsai') ||
      (previous.bonsaiModelSize !== config.bonsaiModelSize)
    ) {
      await stopLlamaServer().catch(() => {});
    }
    ipcMain.emit('config-changed');
    return { success: true };
  });

  // ── CLI Status ──
  handle(IPC.GET_CLI_STATUS, 'settings', () => {
    const config = configManager.load();
    const statuses: Record<string, { found: boolean; path: string | null }> = {};
    for (const [name, provider] of Object.entries(CLI_PROVIDERS)) {
      const customPath = config[provider.configPathKey] || undefined;
      const resolved = resolveCLIPath(provider.name, customPath);
      statuses[name] = { found: !!resolved, path: resolved };
    }
    return statuses;
  });

  handle(IPC.CHOOSE_CLI_PATH, 'settings', async (event, name: unknown) => {
    if (typeof name !== 'string' || !Object.hasOwn(CLI_PROVIDERS, name)) throw new Error('Invalid CLI provider');
    const provider = CLI_PROVIDERS[name as CLIProviderName];
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window?.isFocused()) return null;
    const result = await dialog.showOpenDialog(window, {
      title: `Choose the ${provider.displayName} executable you trust`,
      properties: ['openFile'],
    });
    if (result.canceled || !isTrustedSender(event, 'settings')) return null;
    const selected = resolveCLIPath(provider.name, result.filePaths[0]);
    if (!selected) throw new Error('Select the provider executable.');
    configManager.update({ [provider.configPathKey]: selected });
    ipcMain.emit('config-changed');
    return selected;
  });

  handle(IPC.HAS_API_KEY, 'settings', (_event, profile) => hasApiKey(apiProfile(profile)));
  handle(IPC.SAVE_API_KEY, 'settings', async (event, input: unknown, name: unknown) => {
    const profile = apiProfile(name);
    const key = boundedString(input, 8192).trim();
    if (/[^\x21-\x7E]/.test(key)) throw new Error('Invalid API key format');
    try {
      if (!key) {
        saveApiKey('', profile);
        return { success: true };
      }
      const { apiBaseUrl } = getApiProfileConfig(configManager.load(), profile);
      const origin = apiOrigin(apiBaseUrl, profile);
      if (profile === 'custom') {
        const window = BrowserWindow.fromWebContents(event.sender);
        if (!window?.isFocused()) return { success: false, error: 'Open Settings to approve the API destination.' };
        const approval = await dialog.showMessageBox(window, {
          type: 'question',
          message: `Send this API key to ${origin}?`,
          buttons: ['Cancel', 'Allow'],
          defaultId: 0,
          cancelId: 0,
        });
        if (approval.response !== 1 || !isTrustedSender(event, 'settings')) {
          return { success: false, error: 'API destination approval cancelled.' };
        }
        if (apiOrigin(getApiProfileConfig(configManager.load(), profile).apiBaseUrl, profile) !== origin) {
          return { success: false, error: 'The API destination changed. Save the key again.' };
        }
      }
      saveApiKey(key, profile, origin);
      return { success: true };
    } catch {
      return { success: false, error: 'Could not save the credential. Check the API endpoint and secure storage.' };
    }
  });

  handle(IPC.GET_API_MODELS, 'settings', async (_event, name: unknown) => {
    const profile = apiProfile(name);
    try {
      const config = getApiProfileConfig(configManager.load(), profile);
      apiOrigin(config.apiBaseUrl, profile);
      return {
        success: true,
        models: await listApiModels(config.apiBaseUrl, loadApiKey(profile, config.apiBaseUrl), profile),
      };
    } catch {
      return { success: false, models: [], error: 'Could not load models. Check the API endpoint and key.' };
    }
  });

  // ── History ──
  handle(IPC.GET_HISTORY, 'history', () => {
    return loadHistory();
  });

  handle(IPC.CLEAR_HISTORY, 'history', () => {
    clearHistory();
    return { success: true };
  });

  // ── Local Model ──
  handle(IPC.GET_LOCAL_MODEL_STATUS, 'settings', () => {
    const config = configManager.load();
    return {
      engine: config.localModelEngine,
      t5: getLocalModelStatus(),
      bonsai: {
        models: scanBonsaiModels(),
        server: getLlamaServerStatus(),
      },
    };
  });

  // ── Bonsai Model ──
  handle(IPC.GET_BONSAI_STATUS, 'settings', () => {
    return {
      models: scanBonsaiModels(),
      server: getLlamaServerStatus(),
    };
  });

  handle(IPC.DOWNLOAD_BONSAI_MODEL, 'settings', async (event, size: BonsaiModelSize) => {
    if (!BONSAI_MODELS.some((model) => model.size === size)) throw new Error('Invalid model size');
    try {
      await downloadBonsaiModel(size, (progress) => {
        if (isTrustedSender(event, 'settings')) {
          event.sender.send(IPC.DOWNLOAD_BONSAI_PROGRESS, { size, progress });
        }
      });
      return { success: true };
    } catch (err) {
      if (isTrustedSender(event, 'settings')) {
        event.sender.send(IPC.DOWNLOAD_BONSAI_ERROR, { size, error: 'Model download failed.' });
      }
      return { success: false, error: 'Model download failed.' };
    }
  });

  // ── Inference Device ──
  handle(IPC.GET_INFERENCE_DEVICE, 'settings', () => {
    return getCachedDevice();
  });

  // ── Download Model Variant ──
  handle(IPC.DOWNLOAD_MODEL_VARIANT, 'settings', async (event, variant: LocalModelVariant) => {
    if (!MODEL_VARIANTS.some((model) => model.variant === variant)) throw new Error('Invalid model variant');
    try {
      await downloadVariant(variant, (progress) => {
        if (isTrustedSender(event, 'settings')) {
          event.sender.send(IPC.DOWNLOAD_VARIANT_PROGRESS, { variant, progress });
        }
      });
      return { success: true };
    } catch (err) {
      if (isTrustedSender(event, 'settings')) {
        event.sender.send(IPC.DOWNLOAD_VARIANT_ERROR, { variant, error: 'Model download failed.' });
      }
      return { success: false, error: 'Model download failed.' };
    }
  });

  // ── Export History ──
  handle(IPC.EXPORT_HISTORY, 'history', async (_event, format: 'json' | 'csv') => {
    if (format !== 'json' && format !== 'csv') throw new Error('Invalid history export format');
    const entries = loadHistory();
    const ext = format === 'json' ? 'json' : 'csv';
    const result = await dialog.showSaveDialog({
      title: 'Export Correction History',
      defaultPath: `ghostedit-history.${ext}`,
      filters: [
        format === 'json'
          ? { name: 'JSON', extensions: ['json'] }
          : { name: 'CSV', extensions: ['csv'] },
      ],
    });

    if (result.canceled || !result.filePath) return { success: false };

    let content: string;
    if (format === 'json') {
      content = JSON.stringify(entries, null, 2);
    } else {
      const header = 'id,timestamp,originalText,generatedText,provider,model,durationMs,succeeded\n';
      const rows = entries.map((e) =>
        [e.id, e.timestamp, csvEscape(e.originalText), csvEscape(e.generatedText), e.provider, e.model, e.durationMilliseconds, e.succeeded].join(','),
      );
      content = header + rows.join('\n');
    }

    await fs.promises.writeFile(result.filePath, content, { encoding: 'utf8', mode: 0o600 });
    return { success: true, path: result.filePath };
  });

  // ── Error Log ──
  handle(IPC.GET_ERROR_LOG, 'settings', () => {
    return getErrors();
  });

  // ── System Prompt ──
  handle(IPC.GET_SYSTEM_PROMPT, 'settings', () => {
    const config = configManager.load();
    const engineDefault = config.localModelEngine === 'bonsai'
      ? BONSAI_DEFAULT_SYSTEM_PROMPT
      : DEFAULT_SYSTEM_PROMPT;
    return {
      prompt: configManager.loadSystemPrompt(),
      defaultPrompt: engineDefault,
    };
  });

  handle(IPC.SAVE_SYSTEM_PROMPT, 'settings', (_event, prompt: string) => {
    configManager.saveSystemPrompt(boundedString(prompt, 16000));
    return { success: true };
  });

  // ── Personal Dictionary ──
  handle(IPC.GET_PERSONAL_DICTIONARY, 'settings', () => {
    return configManager.loadPersonalDictionary();
  });

  handle(IPC.SAVE_PERSONAL_DICTIONARY, 'settings', (_event, words: string[]) => {
    configManager.savePersonalDictionary(stringList(words, 2000, 128));
    reloadPersonalDictionary();
    return { success: true };
  });

  // ── Usage Stats ──
  handle(IPC.GET_USAGE_STATS, 'settings', () => {
    return computeUsageStats();
  });

  // ── Re-Correct (run correction again on original text) ──
  handle(IPC.RE_CORRECT, 'history', async (_event, id: unknown) => {
    boundedString(id, 128);
    const entry = loadHistory().find((item) => item.id === id);
    if (!entry) throw new Error('Correction history entry not found');
    const text = boundedString(entry.originalText, 32000);
    try {
      const config = configManager.load();
      const result = await correctText(
        configManager.loadSystemPrompt(),
        text,
        config,
      );
      return { success: true, text: result.text, durationMs: result.durationMs };
    } catch (err: any) {
      return { success: false, error: typeof err === 'object' && err !== null && 'type' in err ? errorToUserMessage(err) : 'Correction failed. Check the provider.' };
    }
  });

  // ── Explain Diff (for interactive preview "Why?" tooltip) ──
  handle(IPC.EXPLAIN_DIFF, 'streaming-preview', async (_event, id: unknown, original: string, corrected: string) => {
    const preview = previewForId(id);
    boundedString(original, 1024);
    boundedString(corrected, 1024);
    if (!preview || !corrected || !preview.original.includes(original) || !preview.corrected.includes(corrected)) {
      throw new Error('Invalid correction preview');
    }
    try {
      const config = configManager.load();
      const prompt = `Explain in 10 words or fewer why "${original}" was changed to "${corrected}". Be specific about the grammar or spelling rule.`;
      const localModel = config.localModelEngine === 'bonsai'
        ? `bonsai-${config.bonsaiModelSize}`
        : 't5-grammar';
      const model = config.provider === 'local'
        ? localModel
        : config.provider === 'openai-compatible'
          ? config.apiModel
          : config.cliModel;
      const result = await correctText(prompt, '', {
        ...config,
        model,
      });
      return { success: true, explanation: result.text };
    } catch {
      // For local model, return a generic category-based explanation
      const lower = original.toLowerCase();
      const lowerCorrected = corrected.toLowerCase();
      if (lower === lowerCorrected) {
        return { success: true, explanation: 'Capitalization fix' };
      }
      return { success: true, explanation: 'Spelling or grammar correction' };
    }
  });

  // ── Inline Correction (for onboarding, no clipboard) ──
  handle(IPC.CORRECT_INLINE, 'settings', async (_event, text: string) => {
    boundedString(text, 32000);
    const config = configManager.load();
    if (config.firstRunComplete) throw new Error('Tryout is available during onboarding');
    try {
      const localModel = config.localModelEngine === 'bonsai'
        ? `bonsai-${config.bonsaiModelSize}`
        : 't5-grammar';
      const model = config.provider === 'local'
        ? localModel
        : config.provider === 'openai-compatible'
          ? config.apiModel
          : config.provider === config.cliProvider
            ? config.cliModel
            : config.model;
      const result = await correctText(
        DEFAULT_SYSTEM_PROMPT,
        text,
        { ...config, model },
      );
      return { success: true, text: result.text };
    } catch (err: any) {
      return { success: false, error: typeof err === 'object' && err !== null && 'type' in err ? errorToUserMessage(err) : 'Correction failed. Check the provider.' };
    }
  });
}

function csvEscape(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}
