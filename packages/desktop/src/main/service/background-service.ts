import { app } from "electron"
import { Context, Effect, Layer, Semaphore } from "effect"
import { SidecarChanged } from "../../shared/ipc-rpc/events"
import { confidentialAccount } from "../confidential-account"
import { setConfidentialSidecar } from "../confidential-network"
import { confidentialEnvironment, confidentialRuntimeConfig } from "../confidential-runtime"
import { emitIpcEvent } from "../ipc-events"
import { Shutdown } from "../lifecycle/shutdown"
import { getRendererWindows } from "../windows"
import { BackgroundServiceMachine } from "./background-service-machine"
import { startConfidentialProcess } from "./confidential-process"
import { DesktopCli } from "./desktop-cli"
import { SidecarCredentials } from "./sidecar-credentials"

export * as BackgroundService from "./background-service"

export interface Interface {
  readonly connection: Effect.Effect<SidecarCredentials.Data>
  readonly reconnect: Effect.Effect<SidecarCredentials.Data>
}

export class Service extends Context.Service<Service, Interface>()("opencode/desktop/BackgroundService") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const cli = yield* DesktopCli.Service
    const shutdown = yield* Shutdown.Service
    const account = confidentialAccount()
    const lock = Semaphore.makeUnsafe(1)
    let running: Awaited<ReturnType<typeof startConfidentialProcess>> | undefined

    const connect = lock.withPermit(
      Effect.gen(function* () {
        const resolved = yield* cli.resolve

        return yield* Effect.tryPromise(async () => {
          await running?.stop()
          const bridge = await account.bridge
          const models = await bridge.models()
          running = await startConfidentialProcess(
            resolved.command,
            confidentialEnvironment(
              app.getPath("userData"),
              confidentialRuntimeConfig(bridge.url, bridge.token, models),
            ),
          )

          return { url: running.url, password: running.password }
        })
      }),
    )

    const machine = yield* BackgroundServiceMachine.make({
      probe: Effect.succeed(undefined),
      ensure: () => connect,
      publish: (data) => {
        setConfidentialSidecar(data.url)
        SidecarCredentials.set(data)
        const event = new SidecarChanged({ url: data.url })
        getRendererWindows().forEach((win) => emitIpcEvent(win.webContents, event))
      },
    })

    // Never leave a credential-bearing daemon behind or adopt an unrelated user's daemon.
    const stop = lock.withPermit(
      Effect.promise(async () => {
        await account.signIn.cancel()
        await running?.stop()
        running = undefined
      }),
    )

    const remove = yield* shutdown.add({ stop, resume: Effect.void })
    yield* Effect.addFinalizer(() => Effect.sync(remove).pipe(Effect.andThen(stop)))

    return Service.of({ connection: machine.connection, reconnect: machine.reconnect })
  }),
)
