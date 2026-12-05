# Browser testing on this project

- On Windows, Chromium startup can generate failed OS logons (Chromium issues [562403601](https://issues.chromium.org/issues/562403601) and [541310282](https://issues.chromium.org/issues/541310282)). Do not reproduce the unmitigated bug.
- Use `npm run test:e2e`, `npm run measure:performance`, or the shared browser functions in `scripts/browser-policy.mjs`. Do not call `chromium.launch`, Puppeteer launch, raw Chrome, or an opaque browser MCP launcher for local verification. Attach to the dedicated session instead.
- Every test browser must have one merged `--disable-features` switch containing `AutofillAiWalletPrivatePasses,AutofillAmbientAutofill` plus all existing disabled features. Verify the actual command line through CDP. Do not replace other disabled features or merely add a second competing switch.
- Reuse the dedicated browser and `reports/test-browser/profile`. Each test gets an isolated browser context; do not replace isolation with persistent shared cookies or storage. Do not use, reset, delete, or copy a normal browser profile.
- Before starting Chromium on Windows, `scripts/windows-security-watch.ps1` must be running in an administrator terminal and producing a fresh readable status. Without Security log access, stop browser work and report that verification is blocked. Never interpret an access error as zero events.
- The first new Chrome 4625 or any 4740 blocks further tests and stops only the owned test instance. Do not retry, stress test the failure, change Windows lockout policies, clear Security logs, or terminate normal Chrome processes.
- Reuse one instance across viewport/theme screenshots and sequential performance runs. Do not run multiple launchers in parallel. Use `npm run browser:stop` when finished. Do not manually remove a stale lock without inspecting its recorded owner.
- Keep security event exports, browser profiles, ports and session files under ignored `reports/`; do not commit local account identifiers or browser data.

See [browser safety and incident verification](docs/BROWSER-SAFETY.md). This constraint also applies to temporary work scripts outside the source tree.
