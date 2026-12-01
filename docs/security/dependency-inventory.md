# Locked dependencies

[Full inventory of 939 lockfile locations](lock-inventory.csv) includes exact versions, directness, optional/dev flags, install-script flag and integrity-field presence. Socket represents the scan as 888 package records. Installed and packaged trees must be measured separately.

| Owner | Resolution and purpose |
|---|---|
| package.json and package-lock.json | Electron 33.4.11 is a direct dev dependency whose binary ships to users. Forge CLI, makers and Vite plugin resolve to 7.11.2. |
| Forge core-utils → @electron/rebuild 3.7.2 | rebuild depends on tar ^6.0.5. The root copy is 6.2.1. Electron node-gyp 10.2.0-electron.1 and cacache 16.1.3 also resolve to it. The node-gyp Git commit is pinned. Socket flags the Git dependency. |
| onnxruntime-node 1.21.0 | Resolves a second tar, 7.5.22, inside the production tree. Published script/install.js imports tar. The vendored runtime is a separate packaging question. |
| Forge prePackage | Invokes scripts/download-llama-server.mjs which uses the OS tar program and a pinned digest. Different implementation from npm tar. |
| forge.config.ts, collectExternalPackages | Native dependencies include nut-js, uiohook, ONNX and sharp. Package copying traverses external modules. Inspect app.asar, unpacked libraries, bundled JS and resources separately. |

The lock flags install scripts on Electron, electron-winstaller, esbuild, fs-xattr, fsevents, macos-alias, onnxruntime-node, protobufjs, sharp and uiohook-napi. Audit each versioned manifest and Git prepare hook before enabling scripts. Reconcile allowScripts with the selected npm version, OS, architecture and updated lock. Electron downloads, model downloads, archive extraction, image parsers and updater endpoints require separate review.
