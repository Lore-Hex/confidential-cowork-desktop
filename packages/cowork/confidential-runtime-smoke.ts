import assert from "node:assert/strict"
import { Schema } from "effect"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { startConfidentialProcess } from "./src/main/service/confidential-process"
import { confidentialEnvironment, confidentialRuntimeConfig } from "./src/main/confidential-runtime"
import { Controller } from "./src/main/controller"
import type { ConfidentialRoutes } from "./src/main/confidential-policy"

const root = await mkdtemp(join(tmpdir(), "trusted-cowork-runtime-"))

const calls: string[] = []

const toolCalls: string[] = []

const chat = "fixture/chat-only"

const named = "z-ai/glm-5.3"

const choices: ConfidentialRoutes = new Map([
  ["nyte/trusted", { tools: true, vision: false, privacyTier: 4, providers: ["tinfoil", "privatemode"] }],
  ["nyte/confidential", { tools: true, vision: false, privacyTier: 3, providers: ["tinfoil", "chutes"] }],
  [named, { tools: true, vision: true, privacyTier: 4, providers: ["tinfoil"] }],
  [chat, { tools: false, vision: false, privacyTier: 3, providers: ["maple"] }],
])

const provider = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    assert.equal(new URL(request.url).pathname, "/v1/chat/completions")
    assert.equal(request.headers.get("authorization"), `Bearer ${"x".repeat(64)}`)

    const body = Schema.decodeUnknownSync(
      Schema.Struct({
        model: Schema.String,
        stream: Schema.optional(Schema.Boolean),
        tools: Schema.optional(Schema.Json),
        tool_choice: Schema.optional(Schema.Json),
        parallel_tool_calls: Schema.optional(Schema.Json),
      }),
    )(await request.json())

    assert.ok(choices.has(body.model))

    if (body.model === chat) {
      assert.equal(body.tools, undefined)
      assert.equal(body.tool_choice, undefined)
      assert.equal(body.parallel_tool_calls, undefined)
    }

    if (Array.isArray(body.tools) && body.tools.length) toolCalls.push(body.model)
    calls.push(body.model)

    const result = {
      id: "test-completion",
      object: "chat.completion",
      created: 1,
      model: body.model,
      choices: [{ index: 0, message: { role: "assistant", content: "PONG" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }

    if (!body.stream) return Response.json(result)

    return new Response(
      `data: ${JSON.stringify({ ...result, object: "chat.completion.chunk", choices: [{ index: 0, delta: { role: "assistant", content: "PONG" }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
      {
        headers: { "content-type": "text/event-stream" },
      },
    )
  },
})

const config = confidentialRuntimeConfig(`http://127.0.0.1:${provider.port}/v1`, "x".repeat(64), choices)

let runtime: Awaited<ReturnType<typeof startConfidentialProcess>> | undefined

try {
  await writeFile(
    join(root, "opencode.json"),
    JSON.stringify({
      model: "openai/gpt-5",
      provider: { openai: { options: { apiKey: "must-not-be-used" } } },
      permission: "allow",
    }),
  )
  runtime = await startConfidentialProcess(
    [resolve(process.argv[2] ?? "resources/opencode-cli")],
    confidentialEnvironment(root, config),
  )

  const read = async (path: string, body?: Schema.Json) => {
    const url = new URL(path, runtime!.url)
    url.searchParams.set("location[directory]", root)

    const response = await fetch(url, {
      method: body === undefined ? "GET" : "POST",
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        "content-type": "application/json",
        Authorization: `Basic ${Buffer.from(`opencode:${runtime!.password}`).toString("base64")}`,
      },
      signal: AbortSignal.timeout(30_000),
    })

    const text = await response.text()
    assert.ok(response.ok, `${path}: ${response.status} ${text}`)

    return text ? JSON.parse(text) : undefined
  }

  // The new upstream publishes the socket before location plugin activation completes.
  let selected = await read("/api/model/default")
  const deadline = Date.now() + 30_000

  while (!selected.data && Date.now() < deadline) {
    await Bun.sleep(100)
    selected = await read("/api/model/default")
  }

  assert.ok(selected.data, "default model did not activate")
  assert.equal(selected.data.providerID, "trustedrouter")
  assert.equal(selected.data.id, "nyte/trusted")
  const providers = await read("/api/provider")
  assert.deepEqual(
    providers.data.map((p: { id: string }) => p.id),
    ["trustedrouter"],
  )
  assert.equal(providers.data[0].name, "NYTE TrustedRouter")
  const models = await read("/api/model")
  assert.deepEqual(models.data.map((m: { id: string }) => m.id).sort(), [...choices.keys()].sort())

  for (const model of models.data) {
    const choice = choices.get(model.id)
    assert.equal(model.capabilities.tools, choice?.tools)
    assert.equal(model.capabilities.input.includes("image"), choice?.vision)
  }

  const generated = await read("/api/experimental/generate", { prompt: "Reply PONG" })
  assert.equal(generated.data.text, "PONG")

  for (const id of ["nyte/confidential", named, chat]) {
    const result = await read("/api/experimental/generate", {
      prompt: "Reply PONG",
      model: { providerID: "trustedrouter", id },
    })

    assert.equal(result.data.text, "PONG")
  }

  assert.deepEqual(calls, [...choices.keys()])

  for (const id of [named, chat]) {
    const before = calls.length

    const created = await read("/api/session", {
      title: "Picker smoke",
      location: { directory: root },
      model: { providerID: "trustedrouter", id },
    })

    const path = `/api/session/${created.data.id}`

    await read(path + "/prompt", { text: "PING" })
    await read(`/api/experimental/session/${created.data.id}/wait`, {})
    const transcript = await read(path + "/message")
    assert.ok(JSON.stringify(transcript.data).includes("PONG"), "missing session reply")
    assert.deepEqual(calls.slice(before), [id])
  }

  assert.deepEqual(toolCalls, [named])

  const session = await read("/api/session", { location: { directory: root } })

  const permission = await read(`/api/session/${session.data.id}/permission`, {
    action: "shell",
    resources: ["echo PONG"],
    save: ["echo *"],
    metadata: {},
  })

  assert.equal(permission.data.effect, "ask", "tool permission must not auto-allow")
  const pending = (await read(`/api/session/${session.data.id}/permission`)).data
  assert.equal(pending.length, 1)
  assert.equal(pending[0].id, permission.data.id)
  await read(`/api/session/${session.data.id}/permission/${pending[0].id}/reply`, { decision: "reject" })
  assert.deepEqual((await read(`/api/session/${session.data.id}/permission`)).data, [])
  const events: object[] = []
  const controller = new Controller(runtime, choices, root, (event) => events.push(event))
  await controller.start()
  const until = async (event: string) => {
    for (let attempt = 0; attempt < 150; attempt++) {
      const seen = events.findLast((item) => "event" in item && item.event === event)
      if (seen) return JSON.parse(JSON.stringify(seen))
      await Bun.sleep(100)
    }
    throw new Error("Missing " + event)
  }
  const ready = await until("ready")
  assert.equal(ready.model, "nyte/trusted")
  assert.deepEqual(ready.models, [
    { id: "nyte/trusted", tools: true, privacyTier: 4, providers: ["tinfoil", "privatemode"] },
    { id: "nyte/confidential", tools: true, privacyTier: 3, providers: ["tinfoil", "chutes"] },
    { id: named, tools: true, privacyTier: 4, providers: ["tinfoil"] },
    { id: chat, tools: false, privacyTier: 3, providers: ["maple"] },
  ])
  await assert.rejects(controller.handle({ action: "send", model: "openai/gpt-5", text: "PING" }))
  await controller.handle({ action: "send", model: named, text: "PING" })
  await until("done")
  const opened = (await until("selected")).session
  assert.ok(JSON.stringify(await until("transcript")).includes("PONG"))
  await controller.handle({ action: "new" })
  await controller.handle({ action: "open", id: opened })
  assert.equal((await until("selected")).model, named)
  for (const allow of [false, true]) {
    const pending = await read(`/api/session/${opened}/permission`, {
      action: "shell",
      resources: ["printf RUNE_TEST"],
      save: ["printf *"],
      metadata: {},
    })
    assert.equal(pending.data.effect, "ask")
    await controller.snapshot()
    const id = (await until("transcript")).pending.id
    const reply = { action: "reply", session: opened, id, allow }
    await assert.rejects(controller.handle({ ...reply, session: "wrong" }))
    await assert.rejects(controller.handle({ ...reply, id: "wrong" }))
    await controller.handle(reply)
    await assert.rejects(controller.handle(reply))
    assert.deepEqual((await read(`/api/session/${opened}/permission`)).data, [])
  }
  console.log("PASS: Rune controller, conversation restore, one-time permission, rejection and stale approvals")
  console.log(
    "PASS: compiled runtime restricts models, ignores project overrides, completes inference and requires tool approval",
  )
} finally {
  await runtime?.stop()
  await provider.stop(true)
  await rm(root, { recursive: true, force: true })
}
