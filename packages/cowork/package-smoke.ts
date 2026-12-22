import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { createInterface } from "node:readline"

const debug = process.argv.includes("--dev")
const bundle = resolve("dist", (debug ? "debug-" : "release-") + process.arch, "Trusted Cowork.app/Contents")
const bin = join(bundle, "MacOS")
const executables = ["Trusted Cowork", "cowork-engine", "cowork-host"]
assert.deepEqual((await readdir(bin)).sort(), executables)
for (const file of executables) {
  const arch = execFileSync("/usr/bin/lipo", ["-archs", join(bin, file)], { encoding: "utf8" })
  assert.equal(arch.trim(), process.arch === "arm64" ? "arm64" : "x86_64")
}
const plist = JSON.parse(
  execFileSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", join(bundle, "Info.plist")], { encoding: "utf8" }),
)
assert.equal(plist.CFBundleIdentifier, "com.trustedrouter.cowork.opencodedesktop" + (debug ? ".rune-dev" : ""))
assert.equal(plist.CFBundleExecutable, "Trusted Cowork")
assert.equal(plist.CFBundleDisplayName, "TrustedCowork")
assert.equal(plist.CFBundleName, "TrustedCowork")
assert.equal(plist.CFBundleIconFile, "Cowork")

// Exercise the compiled, bundled SDK host on isolated pipes. No browser, credentials or grants.
const root = await mkdtemp(join(tmpdir(), "cowork-bundle-"))
const child = spawn(join(bin, "cowork-host"), [], {
  cwd: "/",
  env: { HOME: root, COWORK_PROFILE: root, PATH: "/usr/bin:/bin", DO_NOT_TRACK: "1" },
  stdio: ["pipe", "pipe", "ignore"],
  timeout: 20000,
})
const closed = once(child, "close")
const events = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
const read = async () => {
  const event = await events.next()
  if (event.done) throw new Error("Cowork host closed unexpectedly")
  return JSON.parse(event.value)
}
try {
  child.stdin.write(JSON.stringify({ action: "login" }) + "\n")
  const login = await read()
  assert.equal(login.event, "authorize")
  const url = new URL(login.url)
  assert.equal(url.origin, "https://trustedrouter.com")
  assert.equal(url.pathname, "/auth")
  const callback = new URL(url.searchParams.get("callback_url") ?? "")
  assert.equal(callback.origin, "http://127.0.0.1:3000")
  assert.equal(callback.pathname, "/trcc/oauth")
  assert.ok(callback.searchParams.get("state"))
  assert.match(url.searchParams.get("code_challenge") ?? "", /^[A-Za-z0-9_-]{43}$/)
  assert.equal(url.searchParams.get("code_challenge_method"), "S256")
  child.stdin.write(JSON.stringify({ action: "cancel" }) + "\n")
  let event = await read()
  if (event.event === "login-failed") event = await read()
  assert.equal(event.event, "signed-out")
  child.stdin.end()
  assert.equal((await closed)[0], 0)
  console.log("PASS: native bundle, architectures, SDK PKCE, cancellation and lease shutdown")
} finally {
  child.stdin.end()
  await closed
  await rm(root, { recursive: true, force: true })
}
