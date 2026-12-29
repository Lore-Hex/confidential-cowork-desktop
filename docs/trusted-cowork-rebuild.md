# Trusted Cowork for Rune

## TrustedCowork 0.7.0-alpha.4 candidate

Based on OpenCode 2.7.0, integrating 317 commits through the December 29
`anomalyco/opencode` default branch (`dev`) at
`6501e2e1294a048913635ab151d6557abf4742df` with Rune
`ec7aade8c856af229a291162ddd38b85c564b8e7`. The upstream models.dev
snapshot and local bundled metadata do not authorize any endpoint.

This is the privacy-mode baseline for subsequent signed builds. In Settings >
Preferences > TrustedRouter privacy, the default is Confidential. Selecting
ZDR or Open requires confirmation and a restart. The managed host reads the
preference from a separate Keychain item, never from projects or sessions.
Missing, unreadable or unknown values resolve to Confidential. The original
profile remains Confidential; the other modes have separate engine stores
and Rune profiles. They share the account, not drafts, history or approvals.
Files in a project the user opens are still accessible in that project.

| Mode | Initial model | Allowed prepaid chat routes |
| --- | --- | --- |
| Confidential | `nyte/confidential` | Verified/Confidential and Trusted |
| ZDR | `nyte/zdr` | Explicit zero retention or stronger; confidential compute is not guaranteed |
| Open | `nyte/auto` | All eligible named routes, including providers that can retain content |

Qualify the signed app in isolated QA. Check the first launch and upgrade,
cancel a mode change, switch through all three modes, restart and return to
Confidential. Verify provider badges, tool availability and privacy floors,
including stricter aliases in Open. Verify a draft, chat, selected model and
opt-in auto-accept from one mode never appear in another. Do not use private
content in these tests. Retain all existing login, streaming, tool and sign-out
gates. Earlier candidate notes below describe historical defaults.

## TrustedCowork 0.7.0-alpha.3 candidate

Based on alpha.2, with the NYTE website palette in the default Rune theme.
In a disposable profile, check New Chat and an active conversation in both
light and dark modes. Look for sky or deep teal navigation, lilac selections,
the NYTE mark and a dark arrow on the lime send button. Switch to another
theme and back in Appearance. Repeat the signed-package checks below.

## TrustedCowork 0.7.0-alpha.2 candidate

Integrates 189 commits from anomalyco/opencode dev through
`990ce89a6a615c017e76714a9612e4e5ae9bcf53`. Upstream returned to the same
Rune revision as alpha.1, `591bc516d500b169855c176a50eab40f38c11dec`.
Project attribution in model requests does not change provider selection.
The managed engine retains only the prompt cache key provider plugin.
Chat-only selections still omit tools. Repeat the signed-package tests below
in isolated QA; the alpha.1 release exception does not carry forward.

## TrustedCowork 0.7.0-alpha.1 candidate

This candidate integrates OpenCode dev `efd798dfd7ff95e14eebb8e3b8a0a5875c3605c3`
with its previous Rune pin `591bc516d500b169855c176a50eab40f38c11dec`. The sections below
describe earlier releases. The separate Cowork window is gone. The native
entry point now binds the stock OpenCode desktop to the bundled local
engine. Credentials, PKCE and live route verification remain in the native
broker and SDK host. The macOS application menu handles sign-in and sign-out.
The bundle identifier and engine profile are unchanged; UI preferences
must not be imported from an unrestricted OpenCode install.

The picker uses only the verified live catalog. Stock preferences and project
overrides control auto-accept; it is not enabled by default. Required prompts
and explicit denials must still be respected. Exercise both settings in an
isolated disposable project, confirm persistence after restarting, and inspect
two independent tool results as well as the final response. Do not use a
personal workspace for auto-approval QA.

Before advancing Rune, check the native macOS accessibility tree. In
`d2a013388c`, stable slot IDs can diverge from traversal order, but the
sticky-node lookup still expects sorted element indices. Debug builds panic
in `rune-runtime-a11y` and release builds can miss sticky elements. With an
accessibility client querying the window, open the model picker, scroll from
top to bottom and back several times, filter, clear and reopen it. Confirm
the visible rows change, remain accessible and the same process survives.
Repeat in the signed package. An offscreen-only run misses this failure.

Keep the existing CI, signing and notarization pipeline. In addition to
the compiled engine fixture, verify the actual signed package: fresh PKCE,
Keychain, model list, live confidential streaming, tool approval and denial,
restart, migration and sign-out. An offline provider fixture or public model
catalog check alone does not qualify a release.

## 0.6.0-alpha.5 candidate

OpenCode source: anomalyco/opencode (repository 975734319), dev
`2c035fd4c5aa61c4fbfd3e10ce4368970db9ad91`. This integrates 328 commits since
alpha.4 on OpenCode 2.6.4 and pins Rune to
`5748afe11c8fc34cd4cd58b3117aa40db7607272`. Upstream moved structured
output tool choice out of session requests. Cowork still omits tools on
chat-only sessions and rejects tool fields at the confidential bridge.

## 0.6.0-alpha.4 release

OpenCode source: anomalyco/opencode (repository 975734319), dev
`418adcfc74115b06afe669bf1bc24d14c3d9cf1c`. This integrates 388 commits since
alpha.3, moving to OpenCode 2.6.4 and Rune
`92819f25cdc4095386f09e4dc01f67701f904b90`. The NYTE TrustedRouter picker
retains its per-route privacy, provider and tool labels. The bundled host
continues to enforce the selected route against the live catalog.

## 0.6.0-alpha.3 release

OpenCode source: anomalyco/opencode (repository 975734319), dev
`e5d6b2769452a1043975da2828190c829e465f56`. This integrates 505 commits since
alpha.2, including 191 after `98fc1812863c934772293aa014ccd946b0748c0d`.
The shared session view and streaming code follow OpenCode 2.6.1 and Rune
`6c45abd088ebae4649d0527bfba10c85974133b2`. Cowork keeps its own model
picker, native folder dialog, chat-only restrictions and approval flow.

## 0.6.0-alpha.2 release

OpenCode source: anomalyco/opencode (repository 975734319), dev
`9fab95d6808dc494a80bc3a9eb5da228249ae08f`. This integrates 138 commits since the
first Rune release. The TrustedRouter catalog overlay is preserved and new
upstream provider plugins remain outside the confidential runtime.

## 0.6.0-alpha.1 release

OpenCode source: anomalyco/opencode (repository 975734319), dev
`abe58486108b6112f0089965a1e696ce82ae693f`. The starting tree is Rune, not the old
Electron desktop. The second parent retains the history of the Cowork controls
from `3a9391bba1278477ab59c2d8aa50b28962f5a9e7`.

The macOS entry point is `packages/desktop/apps/cowork`, not the ordinary
OpenCode executable. It embeds Rune's native session-view timeline and composer
and the opencode-kit transcript parser. Do not package the unrestricted
launcher, server discovery, plugin host, remote pairing, browser or updater.
The empty session contains no background logo. The model selector is labeled
NYTE TrustedRouter. The only default is nyte/trusted, tier 4, Tinfoil followed
by PrivateMode. A missing selection requires an explicit user choice.

The native process uses Keychain. The SDK host in `packages/cowork` uses
the same TrustedRouter S256 flow, authenticated loopback bridge and live
eligibility policy. Only this bundled helper receives the key on a private
pipe. The local engine gets a scoped bridge capability and its own password.
Use of the SDK is restricted to the existing auth origin and confidential
ingress. The UI does not accept server addresses. The CLI is built from this
tree without the embedded browser app. Tool grants are per request and
per session; there is no persistent Allow button.

The production app identifier and data root are unchanged. Electron safeStorage
credentials are not imported. Existing users must sign in again with PKCE;
never attempt to extract a key from a previous profile. Use a synthetic profile
to verify conversation migration and stored model selections before release.
Debug builds use a separate .rune-dev profile and Keychain service.

From `packages/cowork`, run `bun run test`, `bash bundle-macos.sh dev`
and `bun package-smoke.ts --dev` with Bun 1.4.4 and rustup on PATH. The
runtime test uses a simulated provider. The package smoke checks the native
layout and the actual SDK's PKCE URL and cancellation without a credential.
Neither test authorizes live use or validates encrypted inference.

The unsigned release staging commands are `bash bundle-macos.sh release` and
`bun package-smoke.ts`. Release requires CI on both architectures, reviewed
signing of both helpers and the native app, notarization of app and DMG,
provenance, independent checksums and Gatekeeper, then signed-app login,
streaming, tool execution/denial, restart, migration and sign-out. Do not
publish from this script or use the old Electron signing command.

## Historical Electron notes

The following entries are historical and do not describe the Rune builds.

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
SDK bridge retains `https://api.confidential.trustedrouter.com/v1` for every
Confidential or Trusted selection, even in the broader pickers. NYTE TrustedRouter
defaults to `nyte/confidential`; `nyte/trusted` remains available (tier 4,
Tinfoil first then PrivateMode). For Confidential each prepaid endpoint must itself advertise tier 3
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

Only the two opt-in modes load the broader catalog through the SDK at
`https://api.trustedrouter.com/v1`. At that origin the hard minimum is
`provider.min_privacy=zdr` for tier 2, `no_store` for tier 1 and `open` for
tier 0. A tier 1 endpoint is not ZDR. Tier 2 requires explicit zero retention
and no content storage. All tiers require a known tier, Credits and an attested
gateway. The displayed badge represents the lowest eligible tier, not the
aggregate model rating. A catalog refresh may revoke but never broaden a grant.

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
