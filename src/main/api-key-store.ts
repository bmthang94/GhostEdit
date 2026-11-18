import * as fs from 'node:fs';
import * as path from 'node:path';
import { safeStorage } from 'electron';
import { configManager } from './config-manager';
import { API_PRESETS, getApiProfileConfig } from '../shared/constants';
import type { OpenAICompatiblePreset } from '../shared/types';
import { apiOrigin } from './api-origin';

function keyPath(profile: OpenAICompatiblePreset, bound: boolean): string {
  if (!Object.hasOwn(API_PRESETS, profile)) throw new Error('Invalid API profile.');
  return path.join(configManager.configDirPath, `api-key-${profile}${bound ? '-origin' : ''}.enc`);
}

function requireEncryption(): void {
  if (!safeStorage.isEncryptionAvailable() ||
      (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) {
    throw new Error('Secure credential storage is unavailable on this system.');
  }
}

export function loadApiKey(
  profile: OpenAICompatiblePreset,
  baseUrl = getApiProfileConfig(configManager.load(), profile).apiBaseUrl,
): string {
  if (!baseUrl.trim()) return '';
  const origin = apiOrigin(baseUrl, profile);
  const bound = keyPath(profile, true);
  if (fs.existsSync(bound)) {
    requireEncryption();
    const credential = JSON.parse(safeStorage.decryptString(fs.readFileSync(bound)));
    if (credential.origin !== origin) throw new Error('Save an API key for the current endpoint.');
    return typeof credential.key === 'string' ? credential.key : '';
  }
  // Older per-provider credentials can only migrate to their preset HTTPS origin.
  // Custom and unlabelled legacy credentials have no evidence of their original destination.
  const legacy = keyPath(profile, false);
  if (!API_PRESETS[profile].baseUrl.startsWith('https:') || !fs.existsSync(legacy)) return '';
  requireEncryption();
  return safeStorage.decryptString(fs.readFileSync(legacy));
}

export function hasApiKey(profile: OpenAICompatiblePreset): boolean {
  try {
    return loadApiKey(profile) !== '';
  } catch {
    return false;
  }
}

export function saveApiKey(apiKey: string, profile: OpenAICompatiblePreset, origin?: string): void {
  const bound = keyPath(profile, true);
  const legacy = keyPath(profile, false);
  if (!apiKey) {
    fs.rmSync(legacy, { force: true });
    fs.rmSync(bound, { force: true });
    return;
  }
  if (!origin) throw new Error('Configure the API endpoint before saving its key.');
  requireEncryption();
  fs.mkdirSync(path.dirname(bound), { recursive: true, mode: 0o700 });
  fs.writeFileSync(bound, safeStorage.encryptString(JSON.stringify({ origin, key: apiKey })), { mode: 0o600 });
  fs.rmSync(legacy, { force: true });
}
