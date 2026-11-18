import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdtemp, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export interface PinnedFile {
  bytes: number;
  sha256: string;
}

export async function fileMatches(file: string, expected: PinnedFile): Promise<boolean> {
  try {
    const stat = await lstat(file);
    if (!stat.isFile() || stat.size !== expected.bytes) return false;
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    return hash.digest('hex') === expected.sha256;
  } catch {
    return false;
  }
}

export async function downloadModelFile(
  url: URL,
  destination: string,
  expected: PinnedFile,
  onProgress?: (progress: number) => void,
): Promise<void> {
  if (await fileMatches(destination, expected)) return;
  const signal = AbortSignal.timeout(600000);
  let response: Response | undefined;
  for (let hops = 0; hops < 6; hops++) {
    if (url.protocol !== 'https:' || url.port || url.username || url.password ||
        (url.hostname !== 'huggingface.co' && !url.hostname.endsWith('.hf.co'))) {
      throw new Error('The model download redirected outside the trusted HTTPS hosts.');
    }
    response = await fetch(url, { redirect: 'manual', signal });
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const location = response.headers.get('location');
    await response.body?.cancel();
    if (!location) throw new Error('The model download returned an invalid redirect.');
    url = new URL(location, url);
  }
  if (!response?.ok || !response.body) throw new Error('The model download failed.');

  const tmp = await mkdtemp(path.join(path.dirname(destination), '.download-'));
  const partial = path.join(tmp, 'model');
  const hash = createHash('sha256');
  let bytes = 0;
  let progress = -1;
  try {
    const check = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        bytes += chunk.length;
        if (bytes > expected.bytes) {
          callback(new Error('The model download exceeded its pinned size.'));
          return;
        }
        hash.update(chunk);
        const percent = Math.min(99, Math.floor(bytes * 100 / expected.bytes));
        if (percent !== progress) {
          progress = percent;
          onProgress?.(percent);
        }
        callback(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(response.body as never), check, createWriteStream(partial, { mode: 0o600 }), { signal });
    if (bytes !== expected.bytes || hash.digest('hex') !== expected.sha256) {
      throw new Error('The downloaded model failed verification.');
    }
    await rename(partial, destination);
    onProgress?.(100);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
