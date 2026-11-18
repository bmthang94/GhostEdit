import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import type { AppConfig, CLIProviderName, ShellRunnerError, CorrectionResult } from '../shared/types';
import {
  resolveCLIPath,
  buildCLIArguments,
  buildRuntimePath,
  isAuthenticationError,
} from './cli-arguments';
import { CLI_PROVIDERS } from '../shared/constants';

/**
 * Port of ShellRunner.swift — runs CLI subprocesses for text correction.
 */

/** Trim output: strip leading/trailing blank lines, trailing whitespace, em-dashes */
function trimOutput(text: string): string {
  let result = text;
  // Remove leading/trailing em-dashes that some CLIs prepend
  result = result.replace(/^—+\s*/g, '').replace(/\s*—+$/g, '');
  // Strip leading/trailing blank lines but keep internal structure
  const lines = result.split('\n');
  let start = 0;
  while (start < lines.length && lines[start].trim() === '') start++;
  let end = lines.length - 1;
  while (end > start && lines[end].trim() === '') end--;
  return lines.slice(start, end + 1).join('\n').trimEnd();
}

/** Classify process failure into a typed error */
function classifyFailure(
  provider: CLIProviderName,
  exitCode: number,
  stdout: string,
  stderr: string,
): ShellRunnerError {
  if (isAuthenticationError(stdout, stderr)) {
    return {
      type: 'authentication-required',
      message: `${CLI_PROVIDERS[provider].displayName} requires authentication. Run: ${CLI_PROVIDERS[provider].authCommand}`,
      provider,
    };
  }
  return {
    type: 'process-failed',
    message: `${CLI_PROVIDERS[provider].displayName} exited with code ${exitCode}`,
    provider,
    exitCode,
  };
}

const maxOutputBytes = 256 * 1024;

async function runCorrection(
  systemPrompt: string,
  selectedText: string,
  config: AppConfig,
  onChunk?: (chunk: string) => void,
): Promise<CorrectionResult> {
  if (!Object.hasOwn(CLI_PROVIDERS, config.provider)) {
    throw { type: 'launch-failed', message: 'Local provider should use local-model-runner' } satisfies ShellRunnerError;
  }

  const provider = config.provider as CLIProviderName;
  const definition = CLI_PROVIDERS[provider];
  const cliPath = resolveCLIPath(provider, config[definition.configPathKey] || undefined);
  if (!cliPath || (process.platform === 'win32' && cliPath.toLowerCase().endsWith('.cmd'))) {
    throw {
      type: 'cli-not-found',
      message: `${definition.displayName} needs a supported executable. Choose it in Settings.`,
      provider,
    } satisfies ShellRunnerError;
  }

  const model = config.model?.trim();
  if (model && !/^[A-Za-z0-9][A-Za-z0-9./:_-]{0,255}$/.test(model)) {
    throw { type: 'launch-failed', message: 'Invalid CLI model name', provider } satisfies ShellRunnerError;
  }
  const prompt = systemPrompt ? `${systemPrompt}\n\nText to correct:\n${selectedText}` : selectedText;
  const args = buildCLIArguments(provider, model || undefined);
  const cwd = mkdtempSync(join(tmpdir(), 'ghostedit-cli-'));
  const startTime = Date.now();
  const env: NodeJS.ProcessEnv = {
    HOME: homedir(),
    PATH: buildRuntimePath(),
    LANG: process.env.LANG,
    TMPDIR: tmpdir(),
    ...(process.platform === 'win32' ? {
      SystemRoot: process.env.SystemRoot, APPDATA: process.env.APPDATA, LOCALAPPDATA: process.env.LOCALAPPDATA,
      USERPROFILE: process.env.USERPROFILE, TEMP: process.env.TEMP,
    } : {}),
  };

  try {
    if (provider === 'gemini') {
      const settings = join(cwd, 'gemini-system-settings.json');
      writeFileSync(settings, JSON.stringify({
        tools: { core: [] },
        experimental: { enableAgents: false },
      }), { mode: 0o600 });
      env.GEMINI_CLI_SYSTEM_SETTINGS_PATH = settings;
    }
    return await new Promise<CorrectionResult>((resolve, reject) => {
      const proc = spawn(cliPath, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
      let bytes = 0;
      let stdout = '';
      let stderr = '';
      let exceeded = false;
      let timedOut = false;
      const decoder = new StringDecoder('utf8');
      const timeout = setTimeout(() => {
        timedOut = true;
        proc.kill('SIGKILL');
      }, config.timeoutSeconds * 1000);

      function track(chunk: Buffer): boolean {
        bytes += chunk.length;
        if (!exceeded && bytes <= maxOutputBytes) return true;
        if (!exceeded) proc.kill('SIGKILL');
        exceeded = true;
        return false;
      }

      proc.stdout.on('data', (chunk: Buffer) => {
        if (!track(chunk)) return;
        const text = decoder.write(chunk);
        stdout += text;
        onChunk?.(text);
      });
      proc.stderr.on('data', (chunk: Buffer) => {
        if (track(chunk)) stderr += chunk.toString();
      });
      proc.once('error', () => {
        clearTimeout(timeout);
        reject({ type: 'launch-failed', message: `Could not start ${definition.displayName}`, provider } satisfies ShellRunnerError);
      });
      proc.once('close', (code) => {
        clearTimeout(timeout);
        if (exceeded) {
          reject({ type: 'process-failed', message: 'CLI output exceeded the size limit', provider } satisfies ShellRunnerError);
        } else if (timedOut || code === null) {
          reject({ type: 'timed-out', message: `${definition.displayName} timed out`, provider } satisfies ShellRunnerError);
        } else if (code !== 0) {
          reject(classifyFailure(provider, code, stdout, stderr));
        } else {
          const text = trimOutput(stdout + decoder.end());
          if (!text) {
            reject({ type: 'empty-response', message: 'Empty CLI response', provider } satisfies ShellRunnerError);
          } else {
            resolve({ text, durationMs: Date.now() - startTime });
          }
        }
      });

      // A CLI can exit before it reads stdin. The exit status supplies the user-facing error.
      proc.stdin.on('error', () => {});
      proc.stdin.end(prompt);
    });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

export function correctText(systemPrompt: string, text: string, config: AppConfig): Promise<CorrectionResult> {
  return runCorrection(systemPrompt, text, config);
}

export function correctTextStreaming(
  systemPrompt: string,
  text: string,
  onChunk: (chunk: string) => void,
  config: AppConfig,
): Promise<CorrectionResult> {
  return runCorrection(systemPrompt, text, config, onChunk);
}
