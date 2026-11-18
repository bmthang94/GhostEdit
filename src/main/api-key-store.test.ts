import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG } from '../shared/constants';
import { hasApiKey, loadApiKey, saveApiKey } from './api-key-store';

let configDirectory: string;
vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'mock-keychain',
    encryptString: (value: string) => Buffer.from(value),
    decryptString: (value: Buffer) => value.toString(),
  },
}));
vi.mock('./config-manager', () => ({
  configManager: {
    get configDirPath() { return configDirectory; },
    load: () => DEFAULT_CONFIG,
  },
}));

beforeEach(() => { configDirectory = mkdtempSync(join(tmpdir(), 'ghostedit-api-test-')); });
afterEach(() => { rmSync(configDirectory, { recursive: true, force: true }); });

describe('API credentials', () => {
  it('returns only presence to settings and removes credentials explicitly', () => {
    expect(hasApiKey('openai')).toBe(false);
    saveApiKey('sample-key', 'openai', 'https://api.openai.com');
    expect(hasApiKey('openai')).toBe(true);
    saveApiKey('', 'openai');
    expect(hasApiKey('openai')).toBe(false);
  });

  it('binds a credential to its approved origin across endpoint changes', () => {
    saveApiKey('sample-key', 'custom', 'https://api.example.com');
    expect(loadApiKey('custom', 'https://api.example.com/v2')).toBe('sample-key');
    expect(() => loadApiKey('custom', 'https://wrong.example.com/v1')).toThrow('Save an API key');
  });

  it('restricts use of legacy credentials to provider-labelled built-in HTTPS origins', () => {
    writeFileSync(join(configDirectory, 'api-key-openai.enc'), 'provider-key');
    writeFileSync(join(configDirectory, 'api-key-custom.enc'), 'custom-key');
    writeFileSync(join(configDirectory, 'api-key.enc'), 'unlabelled-key');
    expect(loadApiKey('openai', 'https://api.openai.com/v1')).toBe('provider-key');
    expect(() => loadApiKey('openai', 'https://wrong.example.com/v1')).toThrow('outside the allowed provider origin');
    expect(loadApiKey('custom', 'https://api.example.com/v1')).toBe('');
    expect(loadApiKey('grok', 'https://api.x.ai/v1')).toBe('');
  });
});
