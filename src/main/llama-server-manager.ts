import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import type { BonsaiModelSize, BonsaiServerStatus } from '../shared/types';
import { LLAMA_SERVER_CONFIG } from '../shared/constants';
import { downloadBonsaiModel, getBonsaiModelPath } from './bonsai-model-manager';
import { ensureLlamaServerRuntime, getBundledLlamaServerPath } from './llama-runtime-manager';

interface Server {
  process: ChildProcess;
  directory: string;
  token: string;
  socketPath?: string;
  port?: number;
  size: BonsaiModelSize;
  healthy: boolean;
}

let running: Server | undefined;
let operations: Promise<unknown> = Promise.resolve();
let shuttingDown = false;

export interface LlamaServerSetupProgress {
  stage: 'server' | 'model' | 'starting';
  progress: number | null;
}

export function getLlamaServerBinaryPath(): string {
  return getBundledLlamaServerPath();
}

function runExclusive<T>(operation: () => Promise<T>): Promise<T> {
  const next = operations.then(operation, operation);
  operations = next;
  return next;
}

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address() as net.AddressInfo;
      probe.close((error) => error ? reject(error) : resolve(address.port));
    });
  });
}

function serverRequest(server: Server, route: string, body: unknown, signal: AbortSignal): Promise<Response> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const call = request({
      ...(server.socketPath ? { socketPath: server.socketPath } : { host: '127.0.0.1', port: server.port }),
      path: route,
      method: payload ? 'POST' : 'GET',
      signal,
      agent: false,
      headers: {
        Authorization: `Bearer ${server.token}`,
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
      },
    }, (response) => {
      const status = response.statusCode ?? 502;
      if (status >= 300 && status < 400) {
        response.destroy();
        reject(new Error('The local model redirected the request.'));
        return;
      }
      resolve(new Response(Readable.toWeb(response) as never, { status }));
    });
    call.once('error', () => reject(new Error('Could not reach the local model.')));
    call.end(payload);
  });
}

export async function requestLlama(size: BonsaiModelSize, body: unknown, configTimeoutSeconds: number): Promise<Response> {
  const server = await ensureLlamaServer(size);
  return serverRequest(server, '/v1/chat/completions', body, AbortSignal.timeout(configTimeoutSeconds * 1000));
}

async function waitForHealthy(server: Server): Promise<void> {
  const deadline = Date.now() + LLAMA_SERVER_CONFIG.healthOverallTimeoutMs;
  while (Date.now() < deadline && running === server && !shuttingDown) {
    try {
      const response = await serverRequest(server, '/health', undefined,
        AbortSignal.timeout(LLAMA_SERVER_CONFIG.healthTimeoutPerAttemptMs));
      await response.body?.cancel();
      if (response.ok && running === server) return;
    } catch {
      // The native process is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, LLAMA_SERVER_CONFIG.healthPollMs));
  }
  throw new Error('The local model did not start.');
}

async function startServer(
  size: BonsaiModelSize,
  onProgress?: (progress: LlamaServerSetupProgress) => void,
): Promise<Server> {
  onProgress?.({ stage: 'server', progress: null });
  const binary = await ensureLlamaServerRuntime((progress) => onProgress?.({ stage: 'server', progress }));
  onProgress?.({ stage: 'model', progress: null });
  await downloadBonsaiModel(size, (progress) => onProgress?.({ stage: 'model', progress }));
  const model = getBonsaiModelPath(size);
  if (!model || shuttingDown) throw new Error('The local model is unavailable.');

  const directory = mkdtempSync(path.join(os.tmpdir(), 'ge-'));
  let server: Server | undefined;
  try {
    const token = randomBytes(32).toString('hex');
    const keyFile = path.join(directory, 'key');
    writeFileSync(keyFile, token + '\n', { mode: 0o600 });
    const socketPath = process.platform === 'win32' ? undefined : path.join(directory, 'llama.sock');
    const port = socketPath ? undefined : await findFreePort();
    onProgress?.({ stage: 'starting', progress: null });
    const libraryDirectory = path.dirname(binary);
    const child = spawn(binary, [
      '-m', model,
      '--host', socketPath ?? '127.0.0.1',
      ...(port ? ['--port', String(port)] : []),
      '--api-key-file', keyFile,
      '--no-webui', '--no-slots', '--log-disable',
      '--ctx-size', String(LLAMA_SERVER_CONFIG.ctxSize),
      '--threads', String(Math.min(8, os.availableParallelism())),
      '--batch-size', String(LLAMA_SERVER_CONFIG.batchSize),
      '-ngl', String(LLAMA_SERVER_CONFIG.nGpuLayers),
    ], {
      stdio: 'ignore',
      env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot }
        : process.platform === 'darwin' ? { DYLD_LIBRARY_PATH: libraryDirectory }
          : { LD_LIBRARY_PATH: libraryDirectory },
    });
    server = { process: child, directory, token, socketPath, port, size, healthy: false };
    const activeServer = server;
    running = server;
    const cleanup = () => {
      if (running === activeServer) running = undefined;
      rmSync(directory, { recursive: true, force: true });
    };
    child.once('error', cleanup);
    child.once('exit', cleanup);
    await waitForHealthy(server);
    server.healthy = true;
    return server;
  } catch (error) {
    if (server) await stopServer(server);
    else rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}

async function stopServer(server: Server): Promise<void> {
  if (running === server) running = undefined;
  const child = server.process;
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise<void>((resolve) => {
    const timeout = setTimeout(() => child.kill('SIGKILL'), LLAMA_SERVER_CONFIG.shutdownGracePeriodMs);
    child.once('close', () => {
      clearTimeout(timeout);
      resolve();
    });
    child.kill('SIGTERM');
  });
}

export function ensureLlamaServer(
  size: BonsaiModelSize,
  onProgress?: (progress: LlamaServerSetupProgress) => void,
): Promise<Server> {
  return runExclusive(async () => {
    if (running?.healthy && running.size === size) return running;
    if (running) await stopServer(running);
    return startServer(size, onProgress);
  });
}

export function stopLlamaServer(): Promise<void> {
  return runExclusive(async () => {
    if (running) await stopServer(running);
  });
}

export function getLlamaServerStatus(): BonsaiServerStatus {
  return {
    running: !!running,
    port: running?.port ?? null,
    healthy: running?.healthy ?? false,
    modelSize: running?.size ?? null,
  };
}

export function shutdownLlamaServer(): void {
  shuttingDown = true;
  if (running) {
    running.process.kill('SIGTERM');
    rmSync(running.directory, { recursive: true, force: true });
  }
}
