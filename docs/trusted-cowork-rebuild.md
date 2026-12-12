# Trusted CoWork rebuild candidate

## Source

- Upstream: OpenCode `dev` (its default branch), version 2.5.1.
- Pinned upstream commit: `c542d43e5a345dab54128787c1b1b706686704b4` (December 12 update).
- Candidate desktop version: `0.5.0-alpha.5`.
- Rebuilt on December 3, 2026, rather than merging the old fork's accumulated conflicts.
- Upstream license and attribution remain intact.

The December 12 sync keeps the Cowork-owned process instead of upstream
service discovery and environment loading. The snapshot keeps TrustedRouter
metadata alongside the updated upstream catalog. It cannot grant eligibility.

## Product boundary

The desktop owns its loopback runtime and never adopts a normal OpenCode daemon.
TrustedRouter PKCE and OS-encrypted credentials remain in the main process. The
SDK bridge retains `https://api.confidential.trustedrouter.com/v1`. NYTE TrustedRouter
defaults to `nyte/trusted` (tier 4, Tinfoil first then PrivateMode). The picker
also offers `nyte/confidential` and individually eligible named chat models.
For a named model each eligible prepaid endpoint must itself advertise tier 3
or 4, an attested gateway, E2EE, confidential compute and zero retention.
The model's aggregate rating cannot qualify other providers. Tool support is
checked on those same endpoints. Chat-only models cannot receive tool definitions.
The Confidential pool uses providers from its verified tool-capable candidates.
The confidential hostname requires the exact ingress field
`provider.min_privacy="confidential"`. The `nyte/trusted` model
adds the stricter tier 4 requirement on every candidate, including retries.
Sending `"trusted"` as this hostname's ingress field fails before authorization.
The bridge pins each named request to its selected model and eligible providers,
preferring Tinfoil where available. Explicit no-fallback requests stay single-route.
Unavailable selections require an explicit change, not a different default.
Project/global configuration cannot replace that provider or relax tool approvals. No alternative API host is used on failure.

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

The results below describe the original December 3 rebuild. They are not evidence
for the December 5 update; that update requires its own full release gates.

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

## December 5 catalog integration

The update incorporates models.dev PR 13539 at `8ff6b237`, including the
December 5 catalog refresh. The bundled snapshot replaces only the TrustedRouter
provider with 190 entries (183 generated models and seven authored routes).
`script/update-trustedrouter-catalog.ts` takes a generated models.dev v2 JSON file
and a downloaded public TrustedRouter catalog, requires a nontruncated inventory,
and generates 495 public chat metadata entries. Run it from `packages/core`.
The new models.dev entries are v2-only so the legacy API stays byte-identical.

The locked runtime uses those names and context limits only for IDs already
admitted by the live confidential/tools allowlist. Static metadata cannot admit
a model, select another host, or change the confidential default. Output remains
capped at 8,192 tokens rather than reserving the entire advertised output window.

`openuncensored/inkling-2-mini-uncensored` advertises a qualifying Chutes endpoint
with tools. Its name and 262,144-token served context are included. Its own lab
definition was added to the models.dev work, but its provider entry remains held
by that PR's missing-reasoning-controls gate: the public API does not establish
its reasoning controls. No host-specific control is invented from another host.
`benthecarman/inkling-2-small-uncensored` advertises confidential Maple chat but
not tools, so it is not admitted as a coding agent. Regression tests cover both.

The prior signed alpha.1 completed fresh-profile OAuth but live inference failed
HTTP 402. That billing/admission cause remains unresolved. Neither this catalog
update nor passing fake-provider tests proves that live release gate resolved.
Alpha.2 is not signed or deployed; production alpha.5 remains unchanged.

Local December 5 checks: 542 desktop tests passed with one Windows-only skip,
all 37 workspace checks passed, and the new changed-file lint gate passed.
The ARM CLI and Electron bundles built successfully. The compiled runtime smoke
passed against a local fake provider, including model restriction, project
override isolation and tool approval; this is not live encrypted inference.
The models.dev refresh passed validation, v1 compatibility and all 29 focused
tests. Its full core suite passed 1,005 tests with one existing case-variant
fixture failure on the case-insensitive macOS filesystem.

Release follow-up: the fresh-profile window smoke now uses bounded native
`app.quit()` and passed, including cleanup. Playwright close and the intermediate
signal workaround did not reliably finish; those are not successful quit gates.
The full local core run was interrupted after a clock-warning assertion failure
and stalled progress. Initializing the test clock before filesystem setup fixes
that assertion without changing its expected warnings. Both warning cases and
the boot-shutdown case pass in a targeted run (3 passed); the complete location
suite also encountered a separate two-second boot-shutdown timeout (22 passed,
1 failed). Full current-source CI and signed/live release gates remain required.
