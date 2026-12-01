# GhostEdit baseline · 18 November 2026

**Decision requested:** review the remediation scope. The Security Gate is open. This assessment covers commit [de1ed14450ff4f189b11cabc88ae1ba89efcd3c0](https://github.com/bmthang94/GhostEdit/tree/de1ed14450ff4f189b11cabc88ae1ba89efcd3c0), GhostEdit 1.9.0. The checkout, lockfile and Socket scan reference the same revision. Local tools were Node 24.11.1 and npm 11.7.0 on Darwin arm64. Evidence comprises source inspection, Socket scan metadata/list/report/raw results, npm registry manifests, published rebuild/ONNX install code and two lock-only npm audits. No lifecycle scripts, application, real prompts or providers were run.

## Existing correction workflow

```mermaid
flowchart TD
  A[global-shortcuts.ts] --> B[performCorrection remembers active window]
  B --> C[Snapshot clipboard and simulate Copy with nut-js]
  C --> D[Protect tokens and run dictionary pre-pass]
  D --> E{Correction cache}
  E -->|miss| F[Dispatcher selects CLI, hosted API or local model]
  E -->|hit| G[Restore protected text]
  F --> G
  G --> H{Preview mode}
  H -->|interactive| I[React diff accepts by action or countdown]
  H -->|passive or direct| J[Apply immediately]
  I -->|accepted| J
  J --> K[Clipboard-only or re-copy selection, delete and paste]
  I -->|rejected| L[History]
  K --> L
```

Electron Forge/Vite builds separate main, preload and React entries. `src/main/index.ts:377` coordinates capture, provider, preview and history. `src/main/correction-dispatcher.ts` routes inference. `src/main/token-preservation.ts` supports token restoration, but the caller allows best-effort restoration on damaged placeholders. `StreamingPreview.tsx` and `DiffView.tsx` provide reusable UI. Vitest covers main, renderer, dispatcher, IPC and token logic. Simulated IPC tests cannot establish native focus or clipboard behavior.

| Priority | Source and verified behavior | Consequence and required action |
|---|---|---|
| P0 | `src/shared/constants.ts:256` defaults to interactive preview with a five-second timer. `StreamingPreview.tsx:88` invokes accept on expiry. `src/main/index.ts:527` and the direct branch apply without review. | Normal use can change the source without a decision. Enforce explicit approval in main across legacy preferences, timers, line correction, undo and suggestion routes. |
| P0 | `index.ts:370` ignores focus failure. `clipboard-manager.ts` checks selected text, then sends Backspace before paste. | Identical text in another window can pass. A failed paste can leave the original deleted. Require verified target identity and a safe replacement primitive. Abort before edits if the target cannot support it. |
| P0 | `src/preload/index.ts` exposes getApiKey and saveConfig. `ipc-handlers.ts:59` returns a decrypted secret without checking the calling window/frame. The same bridge provides history, privileged config and downloads. | A renderer with access can request a key. External compromise was not demonstrated. Return key presence only, scope capabilities by window and validate sender, origin, enums, bounds and payloads in main. |
| P0 | Electron 33.4.11 ships its runtime. Forge executes rebuild code when packaging native modules. | Replace unsupported Electron and affected tooling together. See the two ledgers. |
| P1 | `src/main/openai-compatible-runner.ts` builds requests from configurable origins. Gemini's nativeApiKeyUrl adds the key to the URL. `cli-runner.ts` uses spawn with argv, inherited environment and prompt arguments. `cli-arguments.ts` accepts configured executable paths. | At-rest safeStorage is a useful existing control. Credentials in URLs can reach diagnostics. Bind credentials to validated destinations, verify redirects, use a credential header, minimize child privileges and redact error streams. No shell interpolation found on the inspected macOS argv path. Model-driven CLI tool access also needs review per provider. |
| P1 | `history-store.ts:36` persists JSON. `index.ts` records original and generated text including rejected corrections. Default history limit is 50. `keystroke-monitor.ts` tracks printable input in a 500-character buffer and monitoring defaults on. | Full technical prompts can outlive a session. Keep selection-only capture as the Coach baseline, test denied Accessibility permission, inspect error logs and filesystem modes, ensure local deletion and retention. |
| P1 | `clipboard-manager.ts` snapshots only text and HTML. | Restoring over images, file references or newer clipboard writes risks data loss. Test format preservation and clipboard ownership on both success and cancellation. |
| P1 | `index.ts` and `traffic-light-manager.ts` specify sandbox, context isolation and disabled Node integration. Production windows load local renderer assets. No explicit CSP in index.html or navigation/new-window controls found in searched main source. Fixed System Settings URL is passed to shell.openExternal. | Retain isolation. Restrict navigation, new windows, local-file access and packaged CSP. Check real policies in every packaged window. Treat model output as plain text. |
| P1 | Forge copies native closures and unpacks native libraries. Its prePackage hook pins the fresh llama runtime download by SHA-256, then extracts it. Cached runtime reuse has a separate path. Bonsai resolves a current Hugging Face revision. Local llama binds loopback. | Verify cached executables and libraries, model digest, resource limits and provenance. Test corrupted cache rejection. No custom fuse or signing configuration in forge.config.ts. Inspect actual fuse state, signatures and updater feed. |
| P2 | `auto-updater.ts` disables automatic download/install and explicitly calls downloadUpdate then quitAndInstall. | Establish the fork's release owner, signing identity and verification policy before enabling distributed updates. |

## Open evidence

The packaged runtime, ACLs, native compatibility and hardware behavior remain unverified. No production credential leak, wrong-window incident or compromised release has been observed. See the [dependency inventory](dependency-inventory.md), [vulnerability assessment](vulnerability-assessment.md) and [remediation plan](remediation-plan.md).
