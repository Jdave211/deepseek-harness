# Career Harness release checklist

This checklist covers local packaging invariants, disabled defaults, secret handling and external release checks. Run the machine checks before packaging and record external results without secrets.

## Local checks

Run `pnpm run tools:release-check` for a secret-free JSON report. Static checks pass or fail the command; external signing and OS checks stay `pending-external` or `pending-manual` until performed. Run `pnpm run test:employment` for the Employment deployment and release-check tests.

- **Bundle layering**: default profile bundles are `@deepseek-ai/dsh-base`, `@deepseek-ai/dsh-web-app`, then `@deepseek-ai/dsh-employment` plus the AgentMail, Gmail, Google Calendar, Apply, Resume, Interview and connectors bundles; preparing the same home is idempotent, custom bundles/settings are preserved, and on-demand Notion stays disabled outside defaults.
- **Disabled state**: the Employment bundle defaults `employment-mail` to `provider: none`, Live interview to disabled with no consent and prefilled conservative spend/price defaults, notifications to `desktop: false`, hosting/telemetry/account rows to disabled, and example mail/calendar/realtime files to disabled.
- **Vault safeStorage**: Main seals and opens in `DesktopEmploymentApply` only when Electron `safeStorage.isEncryptionAvailable()` is true; unavailable OS encryption fails with `APPLY_OS_ENCRYPTION_REQUIRED`. `EmploymentVault` keeps only ciphertext on disk and never returns plaintext in state, tools or logs.
- **Update and rollback metadata**: Desktop and root versions match; electron-builder records build version, commit, dirty flag, update channel and unsigned suffix; rollback restores channel feed YAML without moving tags; release evaluation artifacts record version, distinct rollback target and benchmark report.
- **No dev-only package content**: electron-builder excludes source maps and `.tsbuildinfo`; runtime file policy omits declarations, source maps, build caches and Domino test fixtures; the Employment bundle package files exclude tests, output, coverage and evaluation artifacts.
- **Secret, log and artifact scan**: tracked files contain no private key block, cloud/API token pattern, `.env`, vault state, local `output/` directories, coverage output or log files. Repackaged local builds are scanned again with `pnpm run tools:release-check -- --app <app-path>`.
- **Unsigned local package**: build with `pnpm run package:desktop:mac:arm64:unsigned --dir` (or `package:desktop:win:x64:unsigned` on Windows) for local smoke checks, then rerun `tools:release-check -- --app <path>` and exercise launch, vault encryption and package contents. Local unsigned builds pack the private workspace deployment packages required by the `@deepseek-ai/dsh` closure; packaged validation also excludes `.gitkeep` repository placeholders and allows the reviewed build-script denials in generated runtime workspace metadata. Unsigned/ad-hoc builds are not distribution artifacts.
- **Disabled-state smoke**: confirm Settings > Preferences > Mail shows Disabled, Live interview cannot start without consent and an explicit credential reference, desktop notifications remain off by default, and CAPTCHA solving defaults to model vision or uses the chosen 2Captcha/local solver while disabled falls back to manual completion.

## OS verification steps

Perform these on the packaged app for the target platform; record only non-secret results:

1. **OS permissions**: trigger microphone/camera capture in Interviewing, deny once and confirm recovery guidance, grant and confirm capture works, then confirm devices release on exit. For optional Computer Use, grant macOS Accessibility and Screen Recording only when enabling that bundle.
2. **Desktop notification**: enable the opt-in desktop channel, trigger one in-app notification while focused and unfocused, confirm delivery/quiet behavior, and confirm acknowledgement and dedupe after relaunch.
3. **Recording and transcription**: record a short interview rehearsal, stop playback and reload to confirm local persistence, verify SenseVoiceSmall int8 and Silero VAD files by size/SHA-256 under the deployment home, transcribe locally without network, and delete the recording and artifacts.
4. **Vault restart**: save an employer password and CAPTCHA key, relaunch, confirm references remain and plaintext/ciphertext never appear in UI, tool results, logs or profile files; on an OS without safeStorage available confirm the operation fails closed.
5. **Schedule live delivery**: create an Automation task due soon, verify one delivery into the target Session and notification deep link, restart the Host before a missed occurrence, confirm recovery without duplicate delivery. `pnpm run tools:check-schedule` covers the in-process Schedule service delivery and durable reopen.
6. **Update and rollback readiness**: verify the installed build reports version, commit and dirty state; confirm the channel feed points at the expected release and that `rollback-desktop-channel.ts` previews restore without moving tags. Publishing and downloads remain operator operations.

## External signing and distribution

Apple Developer ID signing and notarization require the team's certificate, API key/keychain credentials and Apple acceptance; Windows signing requires its certificate, SignTool and runner setup. Local verification does not possess those credentials, so these remain external release gates. Never place certificate passwords, API keys or signing material in the repository or profile YAML.

## Release evidence

| Date | Check | Result | Non-secret evidence |
| --- | --- | --- | --- |
| 2026-12-17 | Local release checklist (`tools:release-check`) | passed | 7 local checks passed including unsigned `--app` scan; 2 external gates pending, 2 OS checks pending manual |
| 2026-12-17 | Unsigned local packaged app launch and `--app` scan | passed (build/launch/runtime smoke/scan; GUI OS prompts manual) | mac-arm64 `Employment.app`; app process created profile and served `dsh web`, packaged runtime Host/Web/Office smoke and `tools:release-check --app` passed |
| not run | Apple Developer ID signed and notarized build | pending-external | certificate kind, Team ID, notarization submission status |
| not run | Windows signed installer | pending-external | certificate kind, signature verification result |
| not run | OS permissions, notification, recording and SenseVoice on packaged app | pending-manual | target OS, permission outcome, transcription check |
| not run | Packaged vault safeStorage restart check | pending-manual | target OS, fail-closed and relaunch outcome |
