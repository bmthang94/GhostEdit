# Phase 1 remediation · 18 November 2026 ICT

| Decision | Record |
|---|---|
| Baseline | `de1ed14450ff4f189b11cabc88ae1ba89efcd3c0`, Socket `cdb72b15-82e9-4e19-b384-4e424088084b` |
| Owner decision | The owner approved both Phase 1 scope items on 18 November 2026 and later authorized foreground testing with disposable text and a private Socket scan limited to the two npm manifests. |
| Candidate | `6f43b30f19540263f27868f19ea060a09fa6e1fc` on `security/english-coach-phase-1`. |
| Candidate Socket scan | `ae697a2c-4c97-40cf-aadf-9cc61b8887bf`, GitHub-integrated scan of `8029a00` with the same npm manifests as the packaged candidate. No alerts at Socket's warn or error policy level. [Audit](02-post-remediation-audit.md#audit-inputs-and-results). |
| Gate | Pending remaining validation, residual-risk acceptance and separate owner sign-off. Orca's unconfirmed replacement is a known limitation, with explicit clipboard copy planned for Phase 2. [Post-remediation audit](02-post-remediation-audit.md). |

## Dependency and build changes

| Component | Baseline | Candidate |
|---|---|---|
| Electron | 33.4.11 | 45.3.4. The signed local application reported Chromium 156.0.8078.100 and Node 24.22.3. |
| Forge CLI, makers and Vite plugin | 7.11.2 | 8.0.1. Main and preload are explicitly emitted as `.cjs`. The copy hook omits npm `.bin` links. |
| Rebuild / node-gyp | 3.7.2 / Git 10.2.0-electron.1 | 4.2.1 / npm 12.4.0. The new lock contains zero Git dependencies. |
| npm tar | 6.2.1 / nested ONNX 7.5.22 | One installation of 7.5.23 under node-gyp. It is a build-only dependency. OS tar used by llama packaging is separate. |
| Transformers / ONNX Runtime / sharp | 3.8.1 / 1.21.0 / 0.34.5 | 4.3.2 / 1.30.0 / 0.35.5. Updated owning packages resolved the production Sharp advisories. |
| Vite / Vitest | See baseline lock | 6.4.6 / 4.1.12. The final test run used a clean install of the new lock. |
| llama.cpp | b11429 | b11429. Build always stages and hashes inputs from the pinned archive. Main verifies the exact runtime files against a manifest stored inside ASAR before launch. |

The candidate lock has 707 package locations. A clean arm64 install contained 635 entries, all matching their locked versions. The tested host was Apple M2, macOS 27.2.1 (26B131), Node 24.11.1 and npm 11.7.0. The installed dependency engine ranges include Node 22.17.0. The packaged macOS deployment floor is 14.0. The full Mach-O inventory found that the packaged ONNX and nut-js arm64 binaries require 14.0, above the 13.3 floor of llama.cpp. Launch on macOS 14 remains untested. [Lockfile](../../package-lock.json) · [Forge configuration](../../forge.config.ts) · [Electron release](https://releases.electronjs.org/release/v45.3.4)

## Application changes

- Settings receives a Boolean for a saved key. Newly entered values are cleared after saving. Main binds each key to its provider origin, requires native confirmation for a custom keyed origin, rejects redirects, and puts Gemini credentials in a header. Named legacy keys can use their built-in HTTPS origin. Ambiguous older custom or unlabelled keys must be entered again.
- Main assigns windows their roles and requires the registered top frame and URL for privileged IPC. Preview decisions require the focused review window and an active correction ID. The renderer cannot supply the replacement string. The packaged renderer uses a private application protocol, CSP, sandboxing and a default-deny permission policy.
- Correction always opens a review unless the text is unchanged. Legacy timer, direct apply, passive apply, global monitoring, suggestion apply, line correction and simulated undo have no active correction path. The macOS binding requires the same app, window, field, selection and range before writing directly through Accessibility. It checks the resulting range after replacement. In explicit clipboard-only mode, it checks the pasteboard change count before copying. Regular replacement never writes to the clipboard.
- CLI uses a native executable picker, validates the absolute executable path and model, sends the prompt through stdin, limits output and time, and runs with an allowlisted environment and isolated working directory. Tool, extension and connector configuration is restricted per provider. Automatic update invocation is disconnected pending release signing and feed ownership.
- Bonsai models are pinned by revision, byte count and SHA-256. T5 verifies its local configuration, tokenizer and weight files before starting inference. The pinned T5 upstream revision lacks a merged Q4 F16 decoder. That variant fails verification and requires selecting INT8, FP16 or the default Bonsai engine. On Apple Silicon, the packaged llama server uses an authenticated Unix socket inside a private temporary directory.

[IPC handlers](../../src/main/ipc-handlers.ts) · [Renderer boundary](../../src/main/window-security.ts) · [Native selection](../../src/native/selection.mm) · [CLI arguments](../../src/main/cli-arguments.ts) · [Model verification](../../src/main/verified-file.ts)

## Verification

Commands ran in a private staging directory with a scrubbed environment and a disposable home and Electron profile, under the current macOS account. OS account and Keychain isolation were outside this setup. No production credentials were used.

| Command or probe | Result |
|---|---|
| Baseline `npm ci --ignore-scripts`, `npm test`, `npm run build` | Installed 866 entries without lifecycle scripts. 530 tests passed and TypeScript built. |
| Candidate `npm ci --ignore-scripts --no-audit --no-fund` | Clean installation. On macOS ONNX, uiohook and sharp loaded from verified npm packages without enabling their install hooks. |
| `node node_modules/electron/install.js`, `npm rebuild fs-xattr@0.3.1 macos-alias@0.2.12` | Electron's versioned installer and the two required DMG native rebuilds completed. |
| `npm ls electron @electron/rebuild tar vitest --all`, `npm explain tar` | One copy of tar 7.5.23 owned by node-gyp 12.4.0. Vitest 4.1.12 installed. |
| `npm test`, `npm run build`, `npm run make:mac:arm64` | 524 tests passed across 28 files. TypeScript built. Forge produced the signed-for-local-use app, ZIP and DMG. |
| `npm run lint` | Exit 127 at baseline and candidate because `eslint` is absent from the project dependencies. |
| `codesign --verify --deep --strict`, `electron-fuses read --app`, `vtool -show-build` | Ad-hoc integrity verified after correcting the build signing options. Fuses were read from the artifact. See the [audit](02-post-remediation-audit.md) for effective state. |
| Packaged executable and renderer | Signed arm64 binary reached Electron ready and app startup. A background harness loaded the built ASAR main, preload and renderer, checked CSP, blocked popups, denied cross-role history IPC, confirmed the absence of the key-read method and verified registration of both default shortcuts. |
| Probe against packaged native files | uiohook, nut-js, ONNX, sharp (including PNG encoding) and the Accessibility addon loaded under Electron arm64. The native keyboard hook remained idle. |
| Built-in inference and compatible transport | Reached worker health HTTP 200 over a private Unix socket. Models returned 401 without authentication. A real Bonsai 1.7B inference corrected a disposable sentence. See the [audit](02-post-remediation-audit.md) for HTTP adapter coverage. |

The first builds exposed the Forge main filename change, ASAR links escaping from npm `.bin`, and an ad-hoc hardened-runtime error while mapping Electron Framework. Subsequent builds corrected each and ran on Apple Silicon. The ad-hoc candidate uses no Hardened Runtime flag and keeps the Electron renderer sandbox enabled. Distribution requires a project signing/notarization policy. The first foreground attempt stopped at `screen_locked` before a test window opened. After the Mac was unlocked, the coordinator verified TextEdit acceptance, rejection and protection against stale and closed targets. Orca captured the selection and showed a review, but Accept left the draft unchanged and reported an unconfirmed replacement. The independent AGY test confirmed TextEdit operation and reproduced the Orca composer failure. The Accessibility setter returned success while the Orca draft stayed unchanged. Live authenticated CLI tests remain pending. See the [foreground evidence](02-post-remediation-audit.md#foreground-qa-on-apple-m2). Installed CLI versions checked were Codex 0.169.1, Claude Code 2.1.327 and Gemini CLI 0.22.4.

## Deliverables and rollback

The local app, ZIP and DMG are in `out/phase-1`. The audit records their hashes and remaining risks. Keep the baseline artifacts as the evidence for the original revision. To back out the candidate on its security branch, revert the tracked remediation commit. It contains no migration of user histories or credentials. Before downgrading an installed app, account for the new origin-bound key filename and restore any credentials from the owner's backup where needed.
