import { ALL_PROVIDERS, API_PRESETS, BONSAI_MODELS, CLI_PROVIDERS, DEFAULT_CONFIG, TONE_PROMPTS } from '../shared/constants';
import type { AppConfig, CLIProviderName, OpenAICompatiblePreset, TonePreset } from '../shared/types';

export function boundedString(input: unknown, max: number): string {
  if (typeof input !== 'string' || input.length > max || input.includes('\0')) {
    throw new Error('Invalid text payload');
  }
  return input;
}

export function apiProfile(input: unknown): OpenAICompatiblePreset {
  if (typeof input !== 'string' || !Object.hasOwn(API_PRESETS, input)) throw new Error('Invalid API profile');
  return input as OpenAICompatiblePreset;
}

function record(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Object.getPrototypeOf(input) !== Object.prototype) {
    throw new Error('Invalid settings');
  }
  return input as Record<string, unknown>;
}

function enumeration(input: unknown, options: readonly string[]): void {
  if (typeof input !== 'string' || !options.includes(input)) throw new Error('Invalid setting option');
}

function boundedNumber(input: unknown, min: number, max: number): void {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < min || input > max) {
    throw new Error('Invalid numeric setting');
  }
}

export function stringList(input: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(input) || input.length > maxItems) throw new Error('Invalid text list');
  return input.map((entry) => boundedString(entry, maxLength));
}

export function validateConfig(input: unknown): AppConfig {
  const source = record(input);
  const config = { ...DEFAULT_CONFIG };
  const target = config as unknown as Record<string, unknown>;

  // Copy only known keys. Legacy fields are normalized after validation.
  for (const [key, defaultValue] of Object.entries(DEFAULT_CONFIG)) {
    if (!Object.hasOwn(source, key)) continue;
    const value = source[key];
    if (typeof defaultValue === 'string') boundedString(value, 2048);
    if (typeof defaultValue === 'boolean' && typeof value !== 'boolean') throw new Error('Invalid boolean setting');
    if (typeof defaultValue === 'number') boundedNumber(value, 0, 120000);
    if (Array.isArray(defaultValue)) stringList(value, 500, 256);
    target[key] = value;
  }

  enumeration(config.provider, Object.keys(ALL_PROVIDERS));
  enumeration(config.cliProvider, Object.keys(CLI_PROVIDERS));
  enumeration(config.tonePreset, Object.keys(TONE_PROMPTS).concat('default'));
  enumeration(config.localModelEngine, ['bonsai', 't5']);
  enumeration(config.localModelVariant, ['q4f16', 'int8', 'fp16', 'fp32']);
  enumeration(config.bonsaiModelSize, BONSAI_MODELS.map(({ size }) => size));
  enumeration(config.localModelSpeed, ['fast', 'quality']);
  enumeration(config.settingsMode, ['simple', 'advanced']);
  boundedNumber(config.timeoutSeconds, 1, 600);
  boundedNumber(config.historyLimit, 1, 500);

  const profiles = record(config.apiProfiles);
  config.apiProfiles = { ...DEFAULT_CONFIG.apiProfiles };
  for (const name of Object.keys(profiles)) {
    const profile = apiProfile(name);
    const saved = record(profiles[name]);
    if (saved.configured !== undefined && typeof saved.configured !== 'boolean') throw new Error('Invalid API profile settings');
    config.apiProfiles[profile] = {
      baseUrl: boundedString(saved.baseUrl, 2048),
      model: boundedString(saved.model, 256),
      configured: saved.configured,
    };
  }
  const cliModels = record(config.cliModels);
  config.cliModels = { ...DEFAULT_CONFIG.cliModels };
  for (const name of Object.keys(CLI_PROVIDERS) as CLIProviderName[]) {
    if (Object.hasOwn(cliModels, name)) config.cliModels[name] = boundedString(cliModels[name], 256);
  }
  const tones = Object.entries(record(config.appToneOverrides));
  if (tones.length > 500) throw new Error('Too many application settings');
  for (const [name, tone] of tones) {
    boundedString(name, 256);
    enumeration(tone, Object.keys(TONE_PROMPTS).concat('default'));
  }
  config.appToneOverrides = Object.fromEntries(tones) as Record<string, TonePreset>;

  config.activeApiProfile = apiProfile(config.activeApiProfile);
  config.apiPreset = config.activeApiProfile;
  config.apiBaseUrl = config.apiProfiles[config.activeApiProfile].baseUrl;
  config.apiModel = config.apiProfiles[config.activeApiProfile].model;
  return safeCorrectionSettings(config);
}

export function safeCorrectionSettings(config: AppConfig): AppConfig {
  return { ...config, diffPreviewMode: 'interactive', autoPasteDelaySeconds: 0, monitoringEnabled: false, suppressedSuggestions: {} };
}
