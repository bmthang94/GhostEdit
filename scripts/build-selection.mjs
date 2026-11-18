import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const arch = process.argv[2] ?? process.arch;
if (process.platform !== 'darwin' || !['arm64', 'x64'].includes(arch)) {
  throw new Error('The macOS selection binding requires an Apple SDK and a supported architecture.');
}
const root = fileURLToPath(new URL('../', import.meta.url));
const includeDir = path.join(path.dirname(createRequire(import.meta.url).resolve('node-api-headers')), 'include');
const output = path.join(root, 'resources', 'bin', 'selection');
mkdirSync(output, { recursive: true });
const binary = path.join(output, 'ghostedit-selection.node');
execFileSync('/usr/bin/xcrun', [
  'clang++', '-std=c++17', '-fobjc-arc', '-arch', arch === 'x64' ? 'x86_64' : arch,
  '-mmacosx-version-min=13.0', '-dynamiclib', '-undefined', 'dynamic_lookup',
  '-I', includeDir, '-framework', 'AppKit', '-framework', 'ApplicationServices',
  path.join(root, 'src', 'native', 'selection.mm'), '-o', binary,
], { stdio: 'inherit' });
execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', binary], { stdio: 'inherit' });
