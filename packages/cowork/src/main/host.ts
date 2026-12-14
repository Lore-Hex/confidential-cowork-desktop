import { mkdir } from "node:fs/promises"
import { dirname, isAbsolute, join } from "node:path"
import { createInterface } from "node:readline"
import { startConfidentialBridge } from "./confidential-bridge"
import { confidentialEnvironment, confidentialRuntimeConfig } from "./confidential-runtime"
import { startConfidentialProcess } from "./service/confidential-process"
import { TrustedRouterSignIn } from "./trustedrouter-sign-in"
import { Controller } from "./controller"

const profile = process.env.COWORK_PROFILE
if (!profile || !isAbsolute(profile) || process.stdin.isTTY) process.exit(1)
const root = profile
const directory = join(root, "Workspace")
await mkdir(directory, { recursive: true, mode: 0o700 })
const emit = (event: object) => process.stdout.write(JSON.stringify(event) + "\n")
let credential = ""
let controller: Controller | undefined
let runtime: Awaited<ReturnType<typeof startConfidentialProcess>> | undefined
let bridge: Awaited<ReturnType<typeof startConfidentialBridge>> | undefined

// The only peer on these private pipes is the native main process. Never log messages or keys.
const login = new TrustedRouterSignIn({
  openBrowser: async (url) => {
    const destination = new URL(url)
    if (destination.origin !== "https://trustedrouter.com" || destination.pathname !== "/auth")
      throw new Error("Unexpected authorization origin")
    emit({ event: "authorize", url })
  },
  saveKey: async (key) => {
    emit({ event: "store", key })
  },
})

async function close() {
  controller = undefined
  credential = ""
  bridge?.invalidate()
  await login.cancel()
  await runtime?.stop()
  await bridge?.stop()
  runtime = undefined
  bridge = undefined
}

async function connect(key: string) {
  if (!key || runtime) throw new Error("Invalid sign-in")
  credential = key
  bridge = await startConfidentialBridge({
    readKey: async () => {
      if (!credential) throw new Error("Signed out")
      return credential
    },
  })
  const routes = await bridge.models()
  const config = confidentialRuntimeConfig(bridge.url, bridge.token, routes)
  runtime = await startConfidentialProcess(
    [join(dirname(process.execPath), "cowork-engine")],
    confidentialEnvironment(root, config),
  )
  controller = new Controller(runtime, routes, directory, emit)
  await controller.start()
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
lines.once("close", () => {
  credential = ""
  bridge?.invalidate()
  void close().finally(() => process.exit(0))
})
for await (const line of lines) {
  try {
    const input = JSON.parse(line)
    if (input.action === "login" && !credential) {
      void login.start().catch(() => emit({ event: "login-failed" }))
    } else if (input.action === "cancel") {
      await login.cancel()
      emit({ event: "signed-out" })
    } else if (input.action === "connect" && typeof input.key === "string") {
      try {
        await connect(input.key)
      } catch {
        await close()
        emit({ event: "offline" })
      }
    } else if (input.action === "logout") {
      await close()
      emit({ event: "erase" })
    } else if (controller) {
      await controller.handle(input)
    }
  } catch {
    emit({ event: "error" })
  }
}
