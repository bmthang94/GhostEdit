import { API_PRESETS } from '../shared/constants';
import type { OpenAICompatiblePreset } from '../shared/types';

export function apiOrigin(baseUrl: string, profile: OpenAICompatiblePreset): string {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error('Enter a valid API base URL.');
  }

  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const localProfile = profile === 'ollama' || profile === 'lm-studio';
  if (url.username || url.password || url.search || url.hash ||
      (url.protocol !== 'https:' && (url.protocol !== 'http:' || !loopback || (!localProfile && profile !== 'custom'))) ||
      (localProfile && !loopback) ||
      (!localProfile && profile !== 'custom' && url.origin !== new URL(API_PRESETS[profile].baseUrl).origin)) {
    throw new Error('The API base URL is outside the allowed provider origin.');
  }
  return url.origin;
}
