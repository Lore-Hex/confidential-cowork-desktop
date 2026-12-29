import { expect, test } from "bun:test"

const trusted = {
  id: "trustedrouter/trusted",
  supported_parameters: ["tools"],
  trustedrouter: {
    aliases: ["nyte/trusted"],
    route_kind: "trusted_pool",
    supports_chat: true,
    prepaid_available: true,
    attested_gateway: true,
    stores_content: false,
    required_privacy_tier: 4,
    privacy_tier: 4,
    provider_e2ee: true,
    provider_confidential_compute: true,
    provider_zero_data_retention: true,
  },
}

for (const endpoint of ["chat/completions", "responses"]) {
  for (const status of [429, 502, 503, 504]) {
    test(`${endpoint} HTTP ${status} stays on the confidential host without retry`, async () => {
      const urls: string[] = []
      const bodies: unknown[] = []

      const bridge = await startConfidentialBridge({
        readKey: async () => "test-secret",
        fetch: async (input, init) => {
          urls.push(String(input))
          expect(init?.redirect).toBe("error")

          if (String(input).endsWith("/models?include=endpoints")) return Response.json({ data: [trusted] })

          bodies.push(JSON.parse(String(init?.body)))

          return Response.json({ error: { code: "unavailable", message: "private upstream content" } }, { status })
        },
      })

      try {
        const response = await fetch(`${bridge.url}/${endpoint}`, {
          method: "POST",
          headers: { authorization: `Bearer ${bridge.token}` },
          body: JSON.stringify({
            model: "nyte/trusted",
            ...(endpoint === "responses" ? { input: "test" } : { messages: [] }),
          }),
        })

        expect(response.status).toBe(status)
        expect(await response.text()).not.toContain("private upstream content")
        expect(bodies).toEqual([
          expect.objectContaining({
            model: "nyte/trusted",
            provider: {
              min_privacy: "confidential",
              data_collection: "deny",
              usage: "credits",
              order: ["tinfoil", "privatemode"],
              only: ["tinfoil", "privatemode"],
            },
          }),
        ])
        expect(urls).toEqual([
          "https://api.confidential.trustedrouter.com/v1/models?include=endpoints",
          `https://api.confidential.trustedrouter.com/v1/${endpoint}`,
        ])
      } finally {
        await bridge.stop()
      }
    })
  }
}

import { boundedJSON, startConfidentialBridge } from "./confidential-bridge"

test("bridge excludes unverified entries and rejects stale selections before reading credentials", async () => {
  let reads = 0

  const bridge = await startConfidentialBridge({
    readKey: async () => {
      reads++

      return "test-only"
    },
    fetch: async (input) => {
      expect(new URL(String(input)).pathname).toBe("/v1/models")

      return Response.json({ data: [trusted, { id: "moonshotai/kimi-k3" }] })
    },
  })

  try {
    expect([...(await bridge.models()).keys()]).toEqual(["nyte/trusted"])

    const response = await fetch(bridge.url + "/chat/completions", {
      method: "POST",
      headers: { Authorization: "Bearer " + bridge.token },
      body: JSON.stringify({ model: "nyte/confidential", messages: [] }),
    })

    expect(response.ok).toBe(false)
    expect(reads).toBe(0)
  } finally {
    await bridge.stop()
  }
})

test("refresh cannot weaken the displayed tier or add an undisclosed provider before inference", async () => {
  let admitted = true
  let tier = 4
  let provider = "privatemode"
  let reads = 0
  const id = "z-ai/glm-5.3-flash"
  const sent: unknown[] = []

  const bridge = await startConfidentialBridge({
    readKey: async () => {
      reads++

      return "test-only"
    },
    fetch: async (input, init) => {
      if (String(input).endsWith("/models?include=endpoints")) {
        const endpoint = {
          ...trusted.trustedrouter,
          provider,
          privacy_tier: tier,
          usage_type: "Credits",
          provider_e2ee: admitted,
          capabilities: { tools: true, confidential: true },
          supported_parameters: ["tools"],
        }

        return Response.json({
          data: [
            trusted,
            {
              id,
              trustedrouter: {
                route_kind: "model",
                supports_chat: true,
                prepaid_available: true,
                endpoints: [endpoint],
              },
            },
          ],
        })
      }

      sent.push(JSON.parse(String(init?.body)))

      return Response.json({ ok: true })
    },
  })

  try {
    const headers = { authorization: "Bearer " + bridge.token }
    const list = await fetch(bridge.url + "/models", { headers })
    expect((await list.json()).data).toEqual([
      { id: "nyte/trusted", object: "model" },
      { id, object: "model" },
    ])

    const post = () =>
      fetch(bridge.url + "/chat/completions", {
        method: "POST",
        headers,
        body: JSON.stringify({ model: id, allow_fallbacks: false }),
      })

    expect((await post()).ok).toBe(true)
    tier = 3
    bridge.invalidate()
    expect((await post()).ok).toBe(false)
    tier = 4
    provider = "tinfoil"
    bridge.invalidate()
    expect((await post()).ok).toBe(false)
    provider = "privatemode"
    admitted = false
    bridge.invalidate()
    expect((await post()).ok).toBe(false)
    expect(reads).toBe(1)
    expect(sent).toEqual([
      {
        model: id,
        allow_fallbacks: false,
        provider: {
          only: ["privatemode"],
          order: ["privatemode"],
          min_privacy: "confidential",
          data_collection: "deny",
          usage: "credits",
        },
      },
    ])
  } finally {
    await bridge.stop()
  }
})

test("bounded upstream JSON accepts valid data and cancels oversized bodies", async () => {
  expect(await boundedJSON(Response.json({ ok: true }), 32)).toEqual({ ok: true })
  let cancelled = false

  const response = new Response(
    new ReadableStream({
      pull(controller) {
        controller.enqueue(new Uint8Array(64))
      },
      cancel() {
        cancelled = true
      },
    }),
  )

  await expect(boundedJSON(response, 32)).rejects.toThrow("too large")
  expect(cancelled).toBe(true)
})

test("SDK bridge preserves streams and tools while enforcing privacy", async () => {
  const requests: { url: string; body: Record<string, import("effect/Schema").Json>; authorization: string | null }[] =
    []

  const bridge = await startConfidentialBridge({
    readKey: async () => "real-secret",
    fetch: async (input, init) => {
      const url = String(input)
      expect(new URL(url).origin).toBe("https://api.confidential.trustedrouter.com")

      if (url.endsWith("/models?include=endpoints")) return Response.json({ data: [trusted] })
      requests.push({
        url,
        body: JSON.parse(String(init?.body)),
        authorization: new Headers(init?.headers).get("authorization"),
      })
      expect(init?.redirect).toBe("error")

      return new Response('data: {"choices":[{"delta":{"tool_calls":[{"id":"call_1"}]}}]}\n\ndata: [DONE]\n\n', {
        headers: { "Content-Type": "text/event-stream" },
      })
    },
  })

  try {
    const response = await fetch(`${bridge.url}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({
        model: "nyte/trusted",
        stream: true,
        messages: [{ role: "user", content: "hello" }],
        provider: { data_collection: "allow" },
      }),
    })

    expect(response.status).toBe(200)
    expect(await response.text()).toContain("call_1")
    expect(requests).toHaveLength(1)
    expect(requests[0].url).toBe("https://api.confidential.trustedrouter.com/v1/chat/completions")
    expect(requests[0].authorization).toBe("Bearer real-secret")
    expect(requests[0].body.provider).toEqual({
      min_privacy: "confidential",
      data_collection: "deny",
      usage: "credits",
      order: ["tinfoil", "privatemode"],
      only: ["tinfoil", "privatemode"],
    })
    expect(requests[0].body).not.toHaveProperty("store")
  } finally {
    await bridge.stop()
  }
})

test("unauthorized, cross-origin and oversized calls cannot reach inference", async () => {
  let reads = 0

  const bridge = await startConfidentialBridge({
    maxBytes: 32,
    readKey: async () => {
      reads++

      return "secret"
    },
    fetch: async () => Response.json({ data: [trusted] }),
  })

  try {
    expect((await fetch(`${bridge.url}/models`)).status).toBe(401)
    expect(
      (
        await fetch(`${bridge.url}/models`, {
          headers: { authorization: `Bearer ${bridge.token}`, origin: "https://evil.test" },
        })
      ).status,
    ).toBe(401)
    const headers = { authorization: `Bearer ${bridge.token}` }
    expect((await fetch(`${bridge.url}/auth/keys`, { method: "POST", headers })).status).toBe(404)
    expect((await fetch(`${bridge.url}/responses`, { method: "POST", headers, body: "x".repeat(33) })).status).toBe(413)
    expect(reads).toBe(0)
  } finally {
    await bridge.stop()
  }
})

test("upstream failure body cannot leak credentials or prompt content", async () => {
  const bridge = await startConfidentialBridge({
    readKey: async () => "secret",
    fetch: async (input) => {
      expect(new URL(String(input)).origin).toBe("https://api.confidential.trustedrouter.com")

      if (String(input).endsWith("/models?include=endpoints")) return Response.json({ data: [trusted] })
      expect(String(input)).toBe("https://api.confidential.trustedrouter.com/v1/responses")

      return new Response("secret prompt", { status: 503 })
    },
  })

  try {
    const response = await fetch(`${bridge.url}/responses`, {
      method: "POST",
      headers: { authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({ model: "nyte/trusted", input: "hi" }),
    })

    expect(response.status).toBe(503)
    expect(await response.text()).not.toContain("secret")
  } finally {
    await bridge.stop()
  }
})

test("network failures never fall back to another API host", async () => {
  const urls: string[] = []

  const bridge = await startConfidentialBridge({
    readKey: async () => "secret",
    fetch: async (input) => {
      urls.push(String(input))

      if (String(input).endsWith("/models?include=endpoints")) return Response.json({ data: [trusted] })
      throw new TypeError("fetch failed")
    },
  })

  try {
    const response = await fetch(`${bridge.url}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({ model: "nyte/trusted", messages: [] }),
    })

    expect(response.status).toBe(502)
    expect(urls).toEqual([
      "https://api.confidential.trustedrouter.com/v1/models?include=endpoints",
      "https://api.confidential.trustedrouter.com/v1/chat/completions",
    ])
  } finally {
    await bridge.stop()
  }
})
