# Phase 1 post-remediation audit · 18 November 2026 ICT

**Security Gate pending.** The signed local arm64 candidate builds and launches on Apple Silicon. Foreground TextEdit replacement passed. The Orca draft stayed unchanged after Accept, and owner sign-off remains open. Phase 2 remains pending.

## Audit inputs and results

| Evidence | Baseline | Candidate |
|---|---|---|
| Commit | `de1ed14450ff4f189b11cabc88ae1ba89efcd3c0` | `6f43b30f19540263f27868f19ea060a09fa6e1fc` |
| Lock SHA-256 | `ab28ed96cc68ebac5c2b214b50990f021ace84e1d76d01220db0666c524f4fda` | `ec3ff168d175301307d1b17f9805d64420bba41ffab12c79eda4cbdbd70841b2` |
| Socket scan | `cdb72b15-82e9-4e19-b384-4e424088084b` | `ae697a2c-4c97-40cf-aadf-9cc61b8887bf`, GitHub integration scan of `8029a0075a6d3772ae06be500734ea930daeda1a` on `main`. |
| Full npm audit | 1 Critical, 46 High, 14 Moderate, 3 Low | 0 Critical, 31 High, 7 Moderate, 0 Low |
| Production npm audit | 0 Critical, 3 High, 7 Moderate, 0 Low | 0 Critical, 0 High, 7 Moderate, 0 Low |

Baseline commands were `npm audit --package-lock-only --json` and the same with `--omit=dev`. Candidate commands were `npm audit --json` and `npm audit --omit=dev --json` after a clean install. All audit commands reported findings with exit 1. npm counts packages, including findings inherited through dependency edges. The candidate's 31 full-tree High entries originate from two unique High advisories. The seven Moderate entries originate from one unique Moderate advisory. [Baseline advisory ledger](advisories.csv) · [Phase 1 report](01-remediation-report.md)

The owner's GitHub-integrated [Phase 1 Socket scan](https://socket.dev/dashboard/org/bmthang/sbom/ae697a2c-4c97-40cf-aadf-9cc61b8887bf) was created at 19:35:43 ICT on 18 November 2026. Its commit `8029a00` has the same `package.json` and `package-lock.json` as packaged candidate `6f43b30`, verified with Git. Socket CLI `scan report --fold=version --report-level warn` returned `healthy: true` and no alerts at warn or error policy level. At `--report-level defer`, the folded report included 9 monitor and 365 ignore entries. These counts describe the folded response, not all individual occurrences or all distinct alert types. License policy was not included. Raw reports for the candidate and baseline are stored under `out/phase-1/evidence/socket-report-*.json` on the build host. npm audit results and residuals remain applicable.

The prior CLI scan creation attempts used `--tmp --no-set-as-alerts-page` and submitted only the candidate's two npm manifests. The API returned 403, including after the owner signed in with a new token. Responses remain in `out/phase-1/evidence/socket-create*.json`. A later scan `82881983-2267-4ac7-a597-9deb84230e28` points to baseline `de1ed14`, so it is not the candidate scan.

## Critical and High disposition

| Scope in the baseline ledger | Candidate evidence and disposition |
|---|---|
| Electron (12 High) | Updated to supported Electron 45.3.4. No Electron advisory appears in the candidate npm audit. The actual packaged runtime versions and fuses were measured. |
| tar (1 Critical, 8 High) | Removed 6.2.1 and the old Git node-gyp subtree through Forge. The sole installed tar is 7.5.23 in the build tree. Neither tar nor the removed Git dependency is in the packaged ASAR. The separate llama archive is size-capped and hash-checked before unpacking, with a controlled staging path. |
| sharp (3 High) and follow-redirects (1 High) | Resolved after updating Transformers and its sharp/ONNX dependencies and refreshing follow-redirects to 1.16.3. None appears in the candidate production audit. The sharp addon loaded and processed generated PNG data on arm64. |
| brace-expansion (5 High), extract-zip (2), source-map-js (1), tmp (1), undici (4), Vite (1) | None appears in the candidate full audit. The Forge upgrade removed the old archived ZIP extractor path in favor of Electron's internal extractor. Lock changes and a clean installation also refreshed transitive versions. |
| picomatch (2 occurrences of one High) | [GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf) remains on installed tooling. The queried registry's latest version was 4.0.7. No picomatch is present in the app ASAR. The verified build and tests used the reviewed workspace and repository-owned glob configuration. Keep builds isolated from credentials and untrusted glob inputs. |
| image-size (1 High) | [GHSA-w3rx-r6r6-pgpr](https://github.com/advisories/GHSA-w3rx-r6r6-pgpr) remains on Forge DMG maker → electron-installer-dmg → appdmg → image-size 0.7.5. The vulnerable ICNS parser takes the DMG background input in this path. Forge supplied the lock-integrity-covered PNG in the maker dependency. Appdmg copies the ICNS icon separately. No image-size is present in the app ASAR. |

The remaining production Moderate finding is [GHSA-5v7r-6r5c-r473](https://github.com/advisories/GHSA-5v7r-6r5c-r473) through nut-js/Jimp and its `file-type` ASF parser. The packaged native modules load, but the active selection and correction workflow reads text via Accessibility and contains no ASF import path. The project owner owns follow-up on these three advisories. Recheck them at promotion, a relevant upstream fix, or 18 December 2026 ICT, whichever comes first. Owner acceptance is pending.

## Packaged runtime and test evidence

- Electron 45.3.4, Chromium 156.0.8078.100 and Node 24.22.3 ran in the Apple Silicon build. `codesign --verify --deep --strict` passed. Signature is ad-hoc, with no Team ID or notarization.
- Fuses are disabled for RunAsNode, Node environment options, Node CLI inspection arguments and extra file-protocol privileges. Cookie encryption, embedded ASAR integrity and loading only from ASAR are enabled.
- `app.asar` contains compiled main/preload/renderer and the loader's verified llama manifest. `app.asar.unpacked` contains uiohook arm64, nut-js universal macOS, ONNX arm64 and sharp arm64 binaries, along with native files for other supported platforms from upstream packages. `Frameworks` contains arm64 Electron and its helpers. `Resources` contains the arm64 selection addon and llama.cpp executable/libraries. The hardware tests used a disposable profile under the current macOS login.
- The arm64 app booted the pinned Bonsai 1.7B model with no account credential. The packaged process reached health status 200 and returned 401 without the socket credential. Inference corrected the synthetic sentence “She go to school every day.” to “She goes to school every day.” The production OpenAI-compatible adapter also discovered the model and completed two real requests against a separate temporary loopback llama server. The requests exercised the Ollama preset's non-streaming adapter and the Custom preset's SSE adapter. No Ollama daemon or hosted service was used. Unit tests covered API origin constraints, provider-error redaction, role authorization and explicit preview actions.
- The macOS Accessibility APIs expose capture, check and replacement as separate calls. No compare-and-set is available. The implementation rechecks immediately before setting one attribute and never retries an uncertain edit.

## Foreground QA on Apple M2

The first authorized attempt returned `screen_locked` before a window opened. After the owner unlocked the Mac, the coordinator tested the signed app with a fresh profile, pinned offline Bonsai 1.7B and disposable text. The table records the coordinator run. AGY independently repeated the foreground QA on the same ASAR and model digests.

| Case | Observed result |
|---|---|
| TextEdit capture and acceptance | `Cmd+Shift+E` opened a review of “She go to school every day.” The original was intact while review was open. After Accept, the original window regained focus and the selected text read “She goes to school every day.” A second window with the same original sentence remained unchanged. |
| TextEdit rejection | Reject closed the review. The original sentence remained in the focused TextEdit window. |
| TextEdit stale or closed target | Switching to a second window with identical selected text and accepting preserved both windows. Closing the source during review and then accepting also preserved the closed file and the remaining window. GhostEdit displayed “The original window, field or selection changed. Select the text and try again.” for the closed target. The pasteboard change count was unchanged across both attempts. |
| Orca composer | `Cmd+Shift+E` read the draft and opened the correct review. The draft regained focus after Accept, but the original text remained and the isolated history contained only the successful TextEdit edit. The pasteboard change count stayed unchanged. GhostEdit displayed “The target did not confirm replacement. Check the original field before trying again.” A read-only Accessibility probe reported an `AXTextArea`, a readable selected range and a settable selected-text attribute before review. This run did not isolate whether the write call or readback failed. |

The AGY run reproduced successful TextEdit replacement, confirmed no automatic apply after more than five seconds, and reported unchanged pasteboard change counts across acceptance, rejection, and stale and closed targets. It also reproduced the Orca failure. AGY observed that the Accessibility setter returned `kAXErrorSuccess` while reading the composer back showed the original text. This narrows the failure to the Orca edit failing to commit, rather than an error returned by the setter. GhostEdit reported `replacement-failed` instead of recording a successful edit. [AGY evidence on the build host](../../out/phase-1/evidence/foreground-agy.md)

The owner records the Orca result as a known limitation and plans explicit clipboard copy in Phase 2. [Decision](../../plans/handoffs/smart-safe-fallback-plan-update.md)

AGY subsequently exercised the packaged native addon against a live TextEdit selection. Clipboard-only apply copied the correction without changing the document. A conflicting newer clipboard item retained its plain text and HTML, and apply returned `clipboard-changed`. An independently signed test bundle without Accessibility permission loaded the packaged addon and observed `accessibility-denied` on capture with no pasteboard change. These are component-level tests. The packaged application's clipboard-only review UI and its denied-permission message were not exercised by these tests. [AGY evidence](../../out/phase-1/evidence/foreground-remaining-agy.md)

The isolated process log recorded intermittent HUD load errors (`ERR_FAILED (-2)`). AGY reproduced the same error in a separate Electron example by closing a window during navigation. The candidate closes its HUD while navigation can be in flight, making that race a plausible explanation. The standalone reproduction does not establish the cause of every recorded HUD error or rule out an effect on visible feedback. [AGY analysis](../../out/phase-1/evidence/foreground-remaining-agy.md)

## Open validation and approval

| Owner | Remaining criterion |
|---|---|
| Project owner and QA | Complete packaged application-level Accessibility-denied and clipboard-only review QA. Review the HUD load failure and its effect on feedback. Component-level evidence is recorded above. |
| Project owner | Supply disposable provider credentials if live vendor CLI and hosted API tests are required. Current evidence covers CLI arguments, isolated stdin, timeout and output paths in the regression suite, and real local inference. |
| Project owner and QA | Review the candidate Socket scan alongside the npm audit and recorded residuals. The authorized GitHub-integrated scan supplies candidate evidence despite the CLI creation denial. |
| Project owner | Accept documented residuals and approve the Security Gate separately before any Phase 2 work. Signed distribution and update-feed approval require the project's signing identity and ownership. |

## Local artifact checksums

<table>
<tr><th>File under <code>out/phase-1</code></th><th>SHA-256</th></tr>
<tr><td><code>GhostEdit-1.9.0-arm64.dmg</code></td><td><code>98d3e73070fb1e67203d42e031aee5f61d37032b56141cf3726d7f96e9482115</code></td></tr>
<tr><td><code>GhostEdit-darwin-arm64-1.9.0.zip</code></td><td><code>2da0e75a50485c72387a04687868df0630755aea30685b42977f3dff4de774b9</code></td></tr>
<tr><td><code>GhostEdit.app/Contents/Resources/app.asar</code></td><td><code>38a1f69ab2999e0bb9bcde1df8768be5f5037c20076dbb38ba0dd957e58894e4</code></td></tr>
</table>

Run `shasum -a 256` on the listed paths and `codesign --verify --deep --strict out/phase-1/GhostEdit.app` on the bundle. Both `hdiutil verify` and `unzip -tq` passed on the corresponding deliverables. Raw npm audits and package, renderer and runtime logs are in `out/phase-1/evidence` on the build host.
