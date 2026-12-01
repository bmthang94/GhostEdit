---
phase: 3
title: "Validate and deliver the macOS MVP"
status: pending
priority: P1
dependencies: [2]
---

# Phase 3 — Validate and deliver the macOS MVP

**Entry:** reviewed MVP with Phase 1 controls intact.

- [ ] Run independent TypeScript core tests without Electron; enforce import boundaries, typed adapter contracts, SQLite schema migrations and retry-safe recurrence counts. Check category counts across distinct patterns and recurrence of one pattern across sessions.
- [ ] Cover grammar, naturalness, Looks good, technical constraints, provider switching, two real provider paths with explicit test data, timeout, malformed output, user cancellation, retry, explicit replacement, clipboard/focus restoration, restart, filtering, retention and deletion.
- [ ] Exercise the packaged arm64 app in Orca and TextEdit. Verify matching target/selection, popup focus, configurable shortcut, Accessibility granted/denied, restart and failed replacement with source intact. Document unsupported controls and hardware/OS versions. Record failures and rerun the affected tests.
- [ ] Re-scan product dependencies including SQLite and check that product changes preserve the security gate. Deliver the .app, packaging instructions, security reports, version matrix and test evidence. Document architecture, Learning Engine, provider setup, tests, macOS limitations and future roadmap in docs/architecture.md, learning-engine.md, provider-integration.md, testing.md and future-roadmap.md. Reviewer checks every deliverable against the MVP workflow.
