import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable, Transform } from 'node:stream';
import { fileURLToPath } from 'node:url';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
// Update the tag and all target hashes together when refreshing the bundled runtime.
const RELEASE_TAG = 'b11429';

function optionValue(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
}

const targetPlatform = optionValue('--platform', process.platform);
const targetArch = optionValue('--arch', process.arch);
const targetKey = `${targetPlatform}-${targetArch}`;
const dryRun = args.includes('--dry-run');

const TARGETS = {
  'linux-x64': {
    assetName: (tag) => `llama-${tag}-bin-ubuntu-x64.tar.gz`,
    binaryName: 'llama-server',
    patterns: /\.so(?:\..*)?$/,
    sha256: 'f6d25dde8f51133143d1453da4fd5f73b145127177612a283bf7995957af3392',
  },
  'linux-arm64': {
    assetName: (tag) => `llama-${tag}-bin-ubuntu-arm64.tar.gz`,
    binaryName: 'llama-server',
    patterns: /\.so(?:\..*)?$/,
    sha256: 'ed44c0f79c3d02424f62bdc87e106318b0b89f49050e2e80c5f352723d14e00b',
  },
  'darwin-x64': {
    assetName: (tag) => `llama-${tag}-bin-macos-x64.tar.gz`,
    binaryName: 'llama-server',
    patterns: /\.dylib$/,
    sha256: '29ac3ea02be6bd143e824973f2cc5fa74bc4094393a9eaab0ff6814f19dd8522',
  },
  'darwin-arm64': {
    assetName: (tag) => `llama-${tag}-bin-macos-arm64.tar.gz`,
    binaryName: 'llama-server',
    patterns: /\.dylib$/,
    sha256: '740288ec6887be94280a5dfa25b5e23a78285cab104519e6c7e218904ee82459',
  },
  'win32-x64': {
    assetName: (tag) => `llama-${tag}-bin-win-cpu-x64.zip`,
    binaryName: 'llama-server.exe',
    patterns: /\.dll$/,
    sha256: '1283323272b04cd07905816a597a0da810918102de958f4ff6f7bbaa70ed2efe',
  },
  'win32-arm64': {
    assetName: (tag) => `llama-${tag}-bin-win-cpu-arm64.zip`,
    binaryName: 'llama-server.exe',
    patterns: /\.dll$/,
    sha256: 'ee0f631a9e58b146ff50714099d9cb498906af3143a773b580093a9214a8d1e5',
  },
};

const target = TARGETS[targetKey];
const targetDir = path.join(rootDir, 'resources', 'bin', targetKey);
const manifestName = '.llama-server-runtime.json';

async function downloadAsset(url, destination, expectedDigest) {
  let response;
  const signal = AbortSignal.timeout(180000);
  for (let hops = 0; hops < 5; hops++) {
    const destinationUrl = new URL(url);
    if (destinationUrl.protocol !== 'https:' || destinationUrl.port ||
        !['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(destinationUrl.hostname) ||
        destinationUrl.username || destinationUrl.password) throw new Error('Unexpected llama.cpp download host');
    response = await fetch(url, { signal, redirect: 'manual', headers: { 'User-Agent': 'GhostEdit-build' } });
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const location = response.headers.get('location');
    if (!location) throw new Error('Missing llama.cpp redirect destination');
    await response.body?.cancel();
    url = new URL(location, destinationUrl).href;
  }
  if (!response?.ok || !response.body) throw new Error('Archive download failed');
  const totalBytes = Number(response.headers.get('content-length')) || 0;
  let downloadedBytes = 0;
  let lastPercent = -1;
  const progressStream = new Transform({
    transform(chunk, _encoding, callback) {
      downloadedBytes += chunk.length;
      if (downloadedBytes > 512 * 1024 * 1024) return callback(new Error('llama.cpp archive exceeded size limit'));
      if (totalBytes) {
        const percent = Math.floor((downloadedBytes / totalBytes) * 100);
        if (percent !== lastPercent) {
          process.stdout.write(`\r  ${percent}%`);
          lastPercent = percent;
        }
      }
      callback(null, chunk);
    },
    flush(callback) {
      if (totalBytes) process.stdout.write('\n');
      callback();
    },
  });
  await pipeline(Readable.fromWeb(response.body), progressStream, fs.createWriteStream(destination), { signal });

  if (expectedDigest?.startsWith('sha256:')) {
    const actual = createHash('sha256').update(fs.readFileSync(destination)).digest('hex');
    if (actual !== expectedDigest.slice('sha256:'.length)) {
      throw new Error('llama.cpp archive SHA-256 did not match the pinned checksum');
    }
  }
}

function listFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    return entry.isDirectory() ? listFiles(entryPath) : [entryPath];
  });
}

function isSafeArchivePath(entry) {
  const normalized = entry.replaceAll('\\', '/');
  return !normalized.startsWith('/') && !normalized.split('/').includes('..');
}

async function main() {
  if (!target) {
    throw new Error(`No llama.cpp CPU server archive is configured for ${targetKey}`);
  }

  const assetName = target.assetName(RELEASE_TAG);
  const assetUrl = `https://github.com/ggml-org/llama.cpp/releases/download/${RELEASE_TAG}/${assetName}`;

  if (dryRun) {
    console.log(`llama.cpp ${RELEASE_TAG}: ${assetName}`);
    return;
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ghostedit-llama-'));
  const archivePath = path.join(tempDir, assetName);
  const extractedDir = path.join(tempDir, 'extracted');
  fs.mkdirSync(extractedDir);

  try {
    console.log(`Downloading llama.cpp ${RELEASE_TAG} ${assetName}`);
    await downloadAsset(assetUrl, archivePath, `sha256:${target.sha256}`);

    const isZip = assetName.endsWith('.zip');
    const archiveEntries = isZip && process.platform !== 'win32'
      ? execFileSync('unzip', ['-Z1', archivePath], { encoding: 'utf8' }).split('\n').filter(Boolean)
      : execFileSync('tar', ['-tf', archivePath], { encoding: 'utf8' }).split('\n').filter(Boolean);
    if (archiveEntries.some((entry) => !isSafeArchivePath(entry))) {
      throw new Error('llama.cpp archive contains an unsafe file path');
    }

    if (isZip && process.platform !== 'win32') {
      execFileSync('unzip', ['-q', archivePath, '-d', extractedDir], { stdio: 'inherit', timeout: 60000 });
    } else {
      const extractionArgs = isZip
        ? ['-xf', archivePath, '-C', extractedDir]
        : ['-xzf', archivePath, '-C', extractedDir];
      execFileSync('tar', extractionArgs, { stdio: 'inherit', timeout: 60000 });
    }

    const extractedFiles = listFiles(extractedDir);
    const binary = extractedFiles.find((file) => path.basename(file) === target.binaryName);
    if (!binary) throw new Error(`${target.binaryName} was not present in the downloaded release archive`);

    fs.mkdirSync(path.dirname(targetDir), { recursive: true });
    const stageDir = fs.mkdtempSync(path.join(path.dirname(targetDir), '.llama-stage-'));
    try {
      const hashes = {};
      const files = [binary, ...extractedFiles.filter((file) => target.patterns.test(path.basename(file)))];
      for (const file of files) {
        const realFile = fs.realpathSync(file);
        if (!realFile.startsWith(fs.realpathSync(extractedDir) + path.sep) || !fs.statSync(realFile).isFile()) {
          throw new Error('llama.cpp archive contains a file outside the extraction directory');
        }
        const name = path.basename(file);
        if (Object.hasOwn(hashes, name)) throw new Error('Duplicate llama.cpp runtime file');
        const destination = path.join(stageDir, name);
        fs.copyFileSync(realFile, destination);
        if (file === binary && targetPlatform !== 'win32') fs.chmodSync(destination, 0o755);
        const content = fs.readFileSync(destination);
        hashes[name] = { bytes: content.length, sha256: createHash('sha256').update(content).digest('hex') };
      }
      fs.writeFileSync(path.join(stageDir, manifestName), JSON.stringify({
        platform: targetPlatform, arch: targetArch, tag: RELEASE_TAG, asset: assetName, hashes,
      }, null, 2));
      fs.rmSync(targetDir, { recursive: true, force: true });
      fs.renameSync(stageDir, targetDir);
    } finally {
      fs.rmSync(stageDir, { recursive: true, force: true });
    }

    console.log(`Installed llama-server and bundled native libraries in ${targetDir}`);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`Unable to prepare llama-server: ${error.message}`);
  process.exitCode = 1;
});
