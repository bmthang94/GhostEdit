---
title: "English Coach from GhostEdit"
description: "Audit and secure the macOS foundation before adding an independently testable Learning Engine."
status: in-progress
priority: P1
created: 2026-11-18
tags: [security, electron, macos]
---

# English Coach from GhostEdit

**Current milestone.** Phase 0 remediation scope has owner approval. The packaged Phase 1 candidate passed TextEdit in-place QA and verified fail-closed behavior in Orca, now tracked as a Known Limitation. Phase 1 remains in progress pending the remaining checks and separate owner approval. [Owner decision](../../docs/security/01-remediation-report.md) · [Security Gate](phase-01-security.md#gate-sign-off)

**Smart & Safe Fallback.** Preserve verified native AX replacement. Phase 2 adds explicit Clipboard Copy for unsupported web/Electron editors, starting with Orca. Users paste manually. Synthetic keystrokes are prohibited in both phases. [Architecture decision](../handoffs/smart-safe-fallback-plan-update.md)

| Phase | Entry and exit |
|---|---|
| [0 · Security baseline](phase-00-audit.md) | Matching source and Socket revision established. Owner approved remediation scope as recorded in the Phase 1 report. |
| [1 · Security remediation](phase-01-security.md) | In progress. Use the existing signed-for-local-use arm64 artifacts to close the remaining validation and obtain explicit Security Gate approval. |
| [2 · English Coach](phase-02-coach.md) | Pending Gate approval. Deliver explicit selection review with Clipboard Copy fallback, configurable providers and a standalone TypeScript Learning Engine with SQLite storage. |
| [3 · Validation and delivery](phase-03-delivery.md) | Pending Phase 2. Verify packaged TextEdit replacement and Orca Clipboard Copy with manual paste on Apple Silicon. Deliver the app, reports and documentation. |

Acceptance requires a user-approved correction that preserves technical meaning, up to two learning points, safe cancellation and durable span-based learning history. Auto-submission, Orca Send interception, Services, flashcards and a vocabulary dashboard are outside MVP scope.

- [x] Revision, architecture, dependency inventory, advisory register and remediation scope recorded.
- [x] Phase 0 remediation scope approved. [Owner decision](../../docs/security/01-remediation-report.md)
- [x] Phase 1 foreground replacement QA disposition recorded for TextEdit and Orca. [Known Limitation and evidence](phase-01-security.md#foreground-qa-and-known-limitation)
- [x] Candidate Socket scan recorded for the Phase 1 npm manifests. [Socket results](../../docs/security/02-post-remediation-audit.md#audit-inputs-and-results)
- [ ] Security Gate approved with target-hardware evidence.
- [ ] MVP and final delivery accepted.
