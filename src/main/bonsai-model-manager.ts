import * as fs from 'fs';
import * as path from 'path';
import * as os from 'node:os';
import type { BonsaiModelSize, BonsaiModelInfo } from '../shared/types';
import { downloadModelFile } from './verified-file';
import { BONSAI_MODELS, BONSAI_GGUF_FILES, BONSAI_HF_REPOS } from '../shared/constants';

// ── Paths ──

export function getUserBonsaiModelDir(): string {
  return path.join(os.homedir(), '.ghostedit', 'models', 'bonsai');
}

export function getBonsaiModelPath(size: BonsaiModelSize): string | null {
  const filename = BONSAI_GGUF_FILES[size];

  const modelPath = path.join(getUserBonsaiModelDir(), filename);
  return fs.existsSync(modelPath) ? modelPath : null;
}

// ── Scanning ──

let cachedModels: BonsaiModelInfo[] | null = null;
let cacheTimestamp = 0;
const CACHE_TTL = 30_000;

export function scanBonsaiModels(): BonsaiModelInfo[] {
  const now = Date.now();
  if (cachedModels && now - cacheTimestamp < CACHE_TTL) {
    return cachedModels;
  }

  const userDir = getUserBonsaiModelDir();

  const result: BonsaiModelInfo[] = BONSAI_MODELS.map((m) => {
    const filename = BONSAI_GGUF_FILES[m.size];
    const userPath = path.join(userDir, filename);
    const downloaded = fs.existsSync(userPath);

    return {
      size: m.size,
      displayName: m.displayName,
      sizeMB: m.sizeMB,
      available: downloaded,
      bundled: false,
    };
  });

  cachedModels = result;
  cacheTimestamp = now;
  return result;
}

export function invalidateBonsaiModelCache(): void {
  cachedModels = null;
  cacheTimestamp = 0;
}

// ── Download ──

const BONSAI_FILES = {
  '1.7b': {
    revision: '210a9e99f79cb184909d49595906526eb2b3dd9a',
    bytes: 248302272,
    sha256: '3d7c6c90dd98717a203adb22d5eacd2581850e40aa5327e144b97766cae5f7e3',
  },
  '4b': {
    revision: '78f2c2bacd0904ffaba24b4873ed975e5818354a',
    bytes: 572270624,
    sha256: '4524b3f997f0f06444e568d1f26e2efd69effa3218c7ad3047432fb171e42168',
  },
  '8b': {
    revision: '48516770dd04643643e9f9019a2a349cf26c5dbd',
    bytes: 1158654496,
    sha256: '284a335aa3fb2ced3b1b01fcb40b08aa783e3b70832767f0dd2e3fdfa134bd54',
  },
} as const;

async function installBonsaiModel(size: BonsaiModelSize, onProgress?: (progress: number) => void): Promise<void> {
  const destDir = getUserBonsaiModelDir();
  const filename = BONSAI_GGUF_FILES[size];
  const pinned = BONSAI_FILES[size];
  const url = new URL(`https://huggingface.co/${BONSAI_HF_REPOS[size]}/resolve/${pinned.revision}/${filename}`);
  await fs.promises.mkdir(destDir, { recursive: true, mode: 0o700 });
  await downloadModelFile(url, path.join(destDir, filename), pinned, onProgress);
  invalidateBonsaiModelCache();
}

const modelInstallPromises = new Map<BonsaiModelSize, Promise<void>>();

export function downloadBonsaiModel(
  size: BonsaiModelSize,
  onProgress?: (progress: number) => void,
): Promise<void> {
  const existing = modelInstallPromises.get(size);
  if (existing) return existing;

  const installPromise = installBonsaiModel(size, onProgress).finally(() => {
    modelInstallPromises.delete(size);
  });
  modelInstallPromises.set(size, installPromise);
  return installPromise;
}
