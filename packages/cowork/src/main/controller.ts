import { isAbsolute } from "node:path"
import { Schema } from "effect"
import { boundedJSON } from "./confidential-bridge"
import { CONFIDENTIAL_MODEL, type ConfidentialRoutes } from "./confidential-policy"

const id = (value: string) => {
  if (!/^[a-zA-Z0-9_-]{1,256}$/.test(value)) throw new Error("Invalid local ID")
  return value
}

const entries = Schema.decodeUnknownSync(
  Schema.Array(
    Schema.Struct({
      id: Schema.String,
      title: Schema.optional(Schema.String),
      model: Schema.optional(Schema.Struct({ id: Schema.String, providerID: Schema.String })),
    }),
  ),
)

const sendCommand = Schema.Struct({ action: Schema.Literal("send"), model: Schema.String, text: Schema.String })
export const command = Schema.decodeUnknownSync(
  Schema.Union([
    sendCommand,
    Schema.Struct({ action: Schema.Literal("open"), id: Schema.String }),
    Schema.Struct({ action: Schema.Literal("folder"), path: Schema.String }),
    Schema.Struct({
      action: Schema.Literal("reply"),
      session: Schema.String,
      id: Schema.String,
      allow: Schema.Boolean,
    }),
    Schema.Struct({ action: Schema.Literals(["stop", "new", "refresh"]) }),
  ]),
)

// Only typed, session-scoped operations cross the window boundary. No general URL or HTTP proxy.
export class Controller {
  private active = ""
  private busy = false
  private polling = false
  private last = ""
  private history: ReturnType<typeof entries> = []
  private permission = ""

  constructor(
    private readonly runtime: { url: string; password: string },
    private readonly models: ConfidentialRoutes,
    private directory: string,
    private readonly emit: (event: object) => void,
  ) {}

  private async request(path: string, body?: object, timeout = 15000) {
    const url = new URL("/api/" + path, this.runtime.url)
    url.searchParams.set("location[directory]", this.directory)
    const result = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Basic " + Buffer.from("opencode:" + this.runtime.password).toString("base64"),
        "Content-Type": "application/json",
      },
      redirect: "error",
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeout),
    })
    if (!result.ok) throw new Error("Runtime request failed")
    if (result.status === 204 || result.headers.get("content-length") === "0") return
    if (!result.headers.get("content-type")?.includes("json")) return
    return (await boundedJSON(result, 32 * 1024 * 1024)).data
  }

  async start() {
    const deadline = Date.now() + 30000
    while (true) {
      const providers = await this.request("provider")
      if (Array.isArray(providers) && providers.length === 1 && providers[0].id === "trustedrouter") break
      if (Date.now() >= deadline || providers?.length) throw new Error("Unexpected providers")
      await Bun.sleep(150)
    }
    const runtime = await this.request("model")
    if (
      !Array.isArray(runtime) ||
      runtime.length !== this.models.size ||
      new Set(runtime.map((m) => m.id)).size !== this.models.size ||
      runtime.some((m) => !this.models.has(m.id) || this.models.get(m.id)?.tools !== m.capabilities?.tools)
    )
      throw new Error("Model catalog mismatch")
    await this.list()
    this.emit({
      event: "ready",
      directory: this.directory,
      model: CONFIDENTIAL_MODEL,
      models: Array.from(this.models, ([id, { tools, privacyTier, providers }]) => ({
        id,
        tools,
        privacyTier,
        providers,
      })),
    })
  }

  private async list() {
    const data = await this.request("session")
    this.history = entries(data)
    this.emit({ event: "history", items: this.history })
  }

  private select(session: string, model: string) {
    this.active = session
    this.last = ""
    this.permission = ""
    this.emit({ event: "selected", session, model, directory: this.directory })
  }

  async snapshot() {
    if (!this.active || this.polling) return
    const session = this.active
    this.polling = true
    try {
      const path = "session/" + session
      const data = await this.request(path + "/message")
      const permissions = await this.request(path + "/permission")
      if (session !== this.active) return
      const pending = permissions?.[0] ?? null
      this.permission = pending ? id(pending.id) : ""
      const event = { event: "transcript", session, data, pending }
      const encoded = JSON.stringify(event)
      if (this.last !== encoded) this.emit(event)
      this.last = encoded
    } finally {
      this.polling = false
    }
  }

  async handle(input: unknown) {
    const cmd = command(input)
    if (cmd.action === "reply") {
      if (!this.active || this.active !== cmd.session || !this.permission || this.permission !== cmd.id)
        throw new Error("Stale tool request")
      this.permission = ""
      await this.request("session/" + this.active + "/permission/" + id(cmd.id) + "/reply", {
        decision: cmd.allow ? "once" : "reject",
      })
      this.last = ""
      return this.snapshot()
    }
    if (cmd.action === "stop") {
      if (this.active) await this.request("session/" + this.active + "/interrupt", {})
      return
    }
    if (cmd.action === "refresh") return this.snapshot()
    if (this.busy || this.permission) throw new Error("Turn in progress")
    if (cmd.action === "folder") {
      if (!isAbsolute(cmd.path)) throw new Error("Expected a directory")
      this.directory = cmd.path
      this.select("", CONFIDENTIAL_MODEL)
      await this.list()
      return
    }
    if (cmd.action === "new") return this.select("", CONFIDENTIAL_MODEL)
    if (cmd.action === "open") {
      const previous = this.history.find((item) => item.id === cmd.id)
      if (!previous) throw new Error("Unknown conversation")
      const model = previous.model
      this.select(id(previous.id), model?.providerID === "trustedrouter" ? model.id : "")
      return this.snapshot()
    }
    if (cmd.action !== "send" || !cmd.text.trim() || !this.models.has(cmd.model))
      throw new Error("Select an eligible model")
    this.busy = true
    try {
      const model = { id: cmd.model, providerID: "trustedrouter" }
      if (!this.active) {
        const session = await this.request("session", { location: { directory: this.directory }, model })
        this.select(id(session.id), cmd.model)
      } else await this.request("session/" + this.active + "/model", { model })
      const session = this.active
      await this.request("session/" + session + "/prompt", { text: cmd.text })
      this.emit({ event: "accepted" })
      void this.monitor(session)
    } catch (error) {
      this.busy = false
      throw error
    }
  }

  private async monitor(session: string) {
    const timer = setInterval(() => void this.snapshot().catch(() => {}), 300)
    try {
      await this.request("experimental/session/" + session + "/wait", {}, 650000)
      while (this.polling) await Bun.sleep(25)
      await this.snapshot()
      await this.list()
      this.emit({ event: "done" })
    } catch {
      this.emit({ event: "error" })
    } finally {
      clearInterval(timer)
      this.busy = false
    }
  }
}
