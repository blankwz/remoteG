---
name: tauri-macos-signing-and-tray
description: >-
  Runbook for Tauri 2 macOS local fixed-certificate signing (preserving TCC Screen Recording
  and Accessibility permissions across rebuilds), clean system-tray shutdown without zombie
  icons, main-window minimize-to-tray interception, and reliable frameless/fullscreen window closing.
  Use when packaging macOS builds, debugging macOS permission persistence, or editing Tauri tray
  and window lifecycle code.
---

# Tauri 2 macOS Signing, Tray & Window Lifecycle Runbook

## 1. Local macOS Packaging & TCC Permission Persistence
- **Never ship ad-hoc signed local builds** (`codesign --sign -`): ad-hoc signing binds macOS TCC
  (`ScreenCapture` / `Accessibility`) to the binary CDHash, so every rebuild silently invalidates
  previously granted permissions even though System Settings still shows them checked.
- Always build local macOS releases via `bash scripts/mac-build.sh`, which:
  1. Runs `pnpm tauri build --bundles app --config '{"bundle":{"createUpdaterArtifacts":false}}'`
     (skips `.sig` updater signing when `TAURI_SIGNING_PRIVATE_KEY` is unset).
  2. Signs with the persistent login-keychain cert `rd-controller Local Sign`
     (`codesign --force --deep --sign "rd-controller Local Sign" --identifier "com.rd.controller"`).
  3. Verifies `codesign --display -r -` shows `certificate leaf = H"..."` (not `cdhash`).
  4. Repackages the `.dmg` from the signed `.app`.
- If switching from an older ad-hoc build, run `tccutil reset ScreenCapture com.rd.controller` and
  `tccutil reset Accessibility com.rd.controller` once, re-grant, and restart.

## 2. Clean System Tray Shutdown (No Zombie Icons)
- Never leave a background tray refresh thread looping forever holding a cloned `TrayIcon`.
- Gate the refresh loop with an `AtomicBool` (`TRAY_STOP`) checked in short sleep slices (e.g. 100ms).
- On quit (`ID_QUIT`, `quit_app`, and `RunEvent::Exit`):
  1. Set `APP_QUITTING` and `TRAY_STOP`.
  2. Flush intentional disconnect frames (`peer.kick(...)`) and wait ~120ms if peers were active.
  3. Explicitly call `app.remove_tray_by_id("main")` BEFORE exiting so Windows executes
     `Shell_NotifyIcon(NIM_DELETE)` and macOS removes the `NSStatusItem`.
- Gate desktop-only plugins (`tauri-plugin-single-instance`, `tray-icon`) under
  `cfg(not(any(target_os = "android", target_os = "ios")))` so mobile builds never break.

## 3. Window Close & Minimize-to-Tray
- Intercept `WindowEvent::CloseRequested` ONLY for `window.label() == "main"` when `!APP_QUITTING`:
  call `api.prevent_close()` and emit `"main-close-requested"` so the frontend respects the user's
  remembered preference (`ask` / `tray` / `exit`).
- For secondary frameless/fullscreen session windows on macOS, exit fullscreen first
  (`setFullscreen(false)`), call `close()`, and fall back to `destroy()` (requires
  `"core:window:allow-destroy"` in capabilities). Make `disconnect_device` idempotent.
