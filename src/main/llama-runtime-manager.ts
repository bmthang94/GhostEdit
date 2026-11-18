import * as fs from 'node:fs';
import * as path from 'node:path';
import { app } from 'electron';
import { fileMatches, type PinnedFile } from './verified-file';

interface RuntimeTarget {
  binaryName: string;
}

const TARGETS: Record<string, RuntimeTarget> = {
  'linux-x64': { binaryName: 'llama-server' },
  'linux-arm64': { binaryName: 'llama-server' },
  'darwin-x64': { binaryName: 'llama-server' },
  'darwin-arm64': { binaryName: 'llama-server' },
  'win32-x64': { binaryName: 'llama-server.exe' },
  'win32-arm64': { binaryName: 'llama-server.exe' },
};

export function getBundledLlamaServerPath(): string {
  const targetKey = `${process.platform}-${process.arch}`;
  const target = TARGETS[targetKey];
  if (!target) throw new Error(`No bundled llama.cpp server is configured for ${targetKey}`);
  const runtimeDir = app.isPackaged
    ? path.join(process.resourcesPath, targetKey)
    : path.join(app.getAppPath(), 'resources', 'bin', targetKey);
  return path.join(runtimeDir, target.binaryName);
}

export async function ensureLlamaServerRuntime(onProgress?: (progress: number) => void): Promise<string> {
  const binaryPath = getBundledLlamaServerPath();
  const directory = path.dirname(binaryPath);
  const manifest = app.isPackaged
    ? path.join(__dirname, 'llama-runtime-integrity.json')
    : path.join(directory, '.llama-server-runtime.json');
  const { hashes } = JSON.parse(await fs.promises.readFile(manifest, 'utf8')) as { hashes: Record<string, PinnedFile> };
  if (!Object.hasOwn(hashes, path.basename(binaryPath))) throw new Error('The llama.cpp manifest is incomplete.');
  const files = await fs.promises.readdir(directory);
  if (files.some((name) => name !== '.llama-server-runtime.json' && !Object.hasOwn(hashes, name))) {
    throw new Error('The llama.cpp runtime contains unexpected files.');
  }
  for (const [name, pinned] of Object.entries(hashes)) {
    if (name !== path.basename(name) || !await fileMatches(path.join(directory, name), pinned)) {
      throw new Error('The llama.cpp runtime failed verification.');
    }
  }
  onProgress?.(100);
  return binaryPath;
}