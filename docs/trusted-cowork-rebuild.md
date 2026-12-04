# Trusted CoWork rebuild candidate

## Source

- Upstream: OpenCode `dev` (its default branch), version 2.4.4.
- Pinned upstream commit: `3dad49dbcaa90c57ed5c1f1df497c8a5e4b4d3a8`.
- Candidate desktop version: `0.5.0-alpha.1`.
- Rebuilt on December 3, 2026, rather than merging the old fork's accumulated conflicts.
- Upstream license and attribution remain intact.

## Product boundary

The desktop owns its loopback runtime and never adopts a normal OpenCode daemon.
TrustedRouter PKCE and OS-encrypted credentials remain in the main process. The
SDK bridge retains `https://api.confidential.trustedrouter.com/v1`, confidential
eligibility (tiers 3 or 4, E2EE, confidential compute, prepaid and tools), and the
`nyte/confidential` default. Project/global configuration cannot replace that
provider or relax tool approvals. No alternative API host is used on failure.

Remote-server, pairing, browser, updater and debug GUI plugins are excluded from
activation. The renderer can contact only its own runtime and packaged assets.
Root-checked packaged asset reads use a separate main-process session; arbitrary
renderer file URLs remain blocked. Automatic network capture, renderer Sentry
initialization and crash-reporter startup are disabled. Builds require a locally
compiled patched CLI and cannot download an upstream unrestricted CLI instead.

The production application ID is preserved for future migration, but local
checks used disposable profiles only. No installed application, production
download, user session or cloud deployment was changed.

## Verification

- Bun 1.4.4 dependency install completed; lockfile updated for the existing SDK.
- Full lint and all 37 workspace typechecks passed.
- Desktop suite: 645 passed, 6 platform skips, 0 failed.
- Confidential configuration: 15 passed.
- Confidential GUI-plugin allowlist: 1 passed.
- ARM CLI and Electron bundles built successfully.
- Compiled CLI smoke: unauthenticated requests rejected; only TrustedRouter and
  `nyte/confidential` exposed; explicit tool approvals survive hostile project
  configuration. Uses a local fake bridge, not live inference.
- Native desktop inspection: fresh disposable-profile sign-in screen renders
  Trusted CoWork/NYTE, default TrustedRouter sign-in and manual API-key controls.
  No credential was entered; the test app was closed afterward.

## Not a release qualification

Release preparation restored the compiled-runtime inference and Electron network
smokes. The inference smoke exposed stateless generation resolving models before
its separate location's plugins activated; the endpoint now awaits activation,
as the session path already does. Fake-provider PONG and explicit permission
denial pass. The desktop smoke passes sign-in rendering, dragging, manual key
controls, and external/file/extension network denial. Neither smoke uses a real
credential or proves live confidential inference.

Full-core qualification also caught model-definition identity loss from filtering
outside confidential mode. Filtering is now conditional, preserving upstream's
shared caches otherwise. The SQLite snapshot test now creates a table before
serializing, avoiding an empty image while retaining every pragma assertion.
Focused cache and snapshot tests pass; full-core and remote release gates remain
required. The candidate CI uses Bun 1.4.4 and builds the CLI web assets afresh.

This is an unsigned source candidate, not a production release. Still required:
reviewed CI/signing workflow adaptation, signed ARM/Intel packages and provenance,
notarization/Gatekeeper, signed-package real OAuth and encrypted inference,
actual tool allow/deny, restart/sign-out, and existing-user migration. No live
provider-failure injection or Intel interactive test was performed. Keep the
working alpha.5 production downloads until every applicable release gate passes.
