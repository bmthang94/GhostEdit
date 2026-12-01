# Phase 1 review proposal

**Approval pending.** Start on a separate security branch after baseline review. [Execution checklist and gate](../../plans/261118-0656-english-coach-security/phase-01-security.md).

| Component | Baseline | Registry candidate checked on 18 November 2026 | Compatibility condition |
|---|---|---|---|
| Electron | 33.4.11 | 45.3.4 | Supported stable line, test native ABI, Chromium behavior, preload sandbox, Vite output and minimum target macOS. |
| Forge CLI, Vite plugin and makers | 7.11.2 | 8.0.1 | All required maker versions were published. CLI requires Node >=22.13.0. Reconcile configuration, types, hook signatures and packaging output. |
| @electron/rebuild | 3.7.2 | 4.2.1 | Forge core-utils 8.0.1 requests ^4.2.0. Rebuild 4.2.1 uses node-gyp ^12.2.0 and has no direct tar dependency. Check transitive selection and Node engine intersection for the entire new lock. |
| tar | 6.2.1 and 7.5.22 | 7.5.23 current registry candidate where required by consumers | Prefer removal of 6.x via parents. Re-evaluate all remaining copies and verify any reachable archive path. |

Prioritize credential/IPC isolation, unsupported runtime, build inputs and explicit replacement safety. In parallel with dependency analysis, identify pure renderer presentation and provider logic to preserve. Use scoped commits for lock/toolchain, native compatibility and hardening. Avoid forced audit fixes. If an override is necessary, document upstream issue, tested range, removal trigger and owner. Roll back failed candidate commits on the security branch, retain the blocked gate and report compatibility blockers.

Evidence sources include npm version and dependency metadata for the exact candidate releases, lockfile, [Electron support policy](https://www.electronjs.org/docs/latest/tutorial/electron-timelines), [Electron hardening guidance](https://www.electronjs.org/docs/latest/tutorial/security) and [Forge issue history](https://github.com/electron/forge/issues/4228). Recheck the published versions and advisories when implementation starts.
