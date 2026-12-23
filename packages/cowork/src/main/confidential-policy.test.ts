import { describe, expect, test } from "bun:test"
import { CONFIDENTIAL_MODEL, confidentialModels, confidentialRequest } from "./confidential-policy"
import { confidentialRuntimeConfig } from "./confidential-runtime"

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

const endpoint = {
  usage_type: "Credits",
  provider: "tinfoil",
  privacy_tier: 4,
  attested_gateway: true,
  provider_zero_data_retention: true,
  provider_confidential_compute: true,
  provider_e2ee: true,
  stores_content: false,
  capabilities: { confidential: true, tools: true, vision: true },
  supported_parameters: ["tools"],
}

const named = {
  id: "z-ai/glm-5.3",
  trustedrouter: {
    route_kind: "model",
    supports_chat: true,
    prepaid_available: true,
    endpoints: [
      { ...endpoint, provider: "privatemode" },
      { ...endpoint, provider: "ordinary", privacy_tier: 0 },
      endpoint,
    ],
  },
}

const confidential = {
  id: "trustedrouter/confidential",
  supported_parameters: ["tools"],
  trustedrouter: {
    ...trusted.trustedrouter,
    aliases: ["nyte/confidential"],
    route_kind: "e2e_pool",
    default_min_privacy_tier: 3,
    required_privacy_tier: null,
    privacy_tier: 3,
    auto_candidates: [named.id],
  },
}

const trustedOnly = confidentialModels({ data: [trusted] })

describe("confidential model boundary", () => {
  test("the engine gets served limits for new models and both automatic aliases", () => {
    const fresh = {
      ...named,
      id: "fixture/new-model",
      context_length: 1048576,
      top_provider: { max_completion_tokens: 4096 },
    }
    const routes = confidentialModels({
      data: [
        fresh,
        named,
        { ...trusted, context_length: 128000 },
        { ...confidential, context_length: 96000 },
        { ...fresh, id: "fixture/hidden", trustedrouter: { ...fresh.trustedrouter, configuration_hidden: true } },
      ],
    })
    const config = JSON.parse(confidentialRuntimeConfig("http://127.0.0.1:43210/v1", "x".repeat(64), routes))
    expect(config.models).toMatchObject([
      { id: fresh.id, context: 1048576, output: 4096 },
      { id: named.id },
      { id: "nyte/trusted", context: 128000 },
      { id: "nyte/confidential", context: 96000 },
    ])
  })

  test("invalid catalog limits never override fallback metadata", () => {
    const model = { ...named, context_length: -1, top_provider: { context_length: 65536, max_completion_tokens: 0.5 } }
    const route = confidentialModels({ data: [model] }).get(named.id)
    expect(route?.context).toBe(65536)
    expect(route?.output).toBeUndefined()
  })

  test("reasoning effort must be supported by every eligible endpoint and cannot appear on refresh", () => {
    const model = "benthecarman/deepseek-v4.1-flash-1214-uncensored"
    const maple = { ...endpoint, provider: "maple", supported_parameters: ["tools", "tool_choice", "max_tokens"] }
    const supports = { ...endpoint, supported_parameters: ["tools", "reasoning_effort"] }
    const catalog = (...endpoints: (typeof endpoint)[]) => ({
      data: [{ id: model, trustedrouter: { ...named.trustedrouter, endpoints } }],
    })
    const body = { model, reasoning_effort: "medium", max_completion_tokens: 1200, tools: [{ type: "function" }] }
    const initial = confidentialModels(catalog(maple, supports))
    for (const routes of [
      confidentialModels(catalog(maple)),
      initial,
      confidentialModels(catalog(supports), initial),
      confidentialModels(catalog({ ...maple, supported_parameters: ["tools"] }), confidentialModels(catalog(maple))),
    ]) {
      const request = confidentialRequest(body, routes)
      expect(request).not.toHaveProperty("reasoning_effort")
      expect(request.max_completion_tokens).toBe(1200)
      expect(request.tools).toEqual(body.tools)
      expect(request.provider.min_privacy).toBe("confidential")
    }
    expect(confidentialRequest(body, confidentialModels(catalog(supports))).reasoning_effort).toBe("medium")
  })

  test("pools and named models have distinct, verified provider constraints", () => {
    const maple = {
      id: "amazon/ergo",
      trustedrouter: { ...named.trustedrouter, endpoints: [{ ...endpoint, provider: "maple", privacy_tier: 3 }] },
    }

    const pool = {
      ...confidential,
      trustedrouter: { ...confidential.trustedrouter, auto_candidates: [maple.id, named.id] },
    }

    const routes = confidentialModels({ data: [pool, named, maple, trusted] })
    expect(routes.size).toBe(4)
    expect(routes.get("nyte/trusted")?.privacyTier).toBe(4)
    expect(routes.get("nyte/confidential")?.privacyTier).toBe(3)
    expect(routes.get(named.id)?.privacyTier).toBe(4)
    expect(routes.get(maple.id)?.privacyTier).toBe(3)
    expect(routes.get("nyte/trusted")?.providers).toEqual(["tinfoil", "privatemode"])
    expect(routes.get("nyte/confidential")?.providers).toEqual(["tinfoil", "maple", "privatemode"])
    expect(routes.get(maple.id)?.providers).toEqual(["maple"])
    const body = confidentialRequest({ model: named.id, provider: { only: ["ordinary"] } }, routes)
    expect(body.model).toBe(named.id)
    expect(body.provider.only).toEqual(["tinfoil", "privatemode"])
    expect(body.provider.order).toEqual(body.provider.only)
    expect(body.provider.min_privacy).toBe("confidential")
    expect(routes.get(named.id)?.vision).toBe(true)
  })

  test("the badge reflects the weakest eligible endpoint, not the aggregate or first provider", () => {
    const route = (other: typeof endpoint) =>
      confidentialModels({
        data: [
          { ...named, trustedrouter: { ...named.trustedrouter, privacy_tier: 4, endpoints: [endpoint, other] } },
          { ...confidential, trustedrouter: { ...confidential.trustedrouter, privacy_tier: 4 } },
        ],
      })

    const maple = { ...endpoint, provider: "maple", privacy_tier: 3 }
    expect(route(maple).get(named.id)).toMatchObject({ privacyTier: 3, providers: ["tinfoil", "maple"] })
    expect(route({ ...endpoint, privacy_tier: 3 }).get(named.id)?.privacyTier).toBe(3)
    const excluded = route({ ...maple, provider_e2ee: false })
    expect(excluded.get(named.id)).toMatchObject({ privacyTier: 4, providers: ["tinfoil"] })
    expect(excluded.get("nyte/confidential")?.privacyTier).toBe(3)
  })

  test("a refresh keeps remaining named providers without expanding the confidential pool", () => {
    const other = {
      ...named,
      id: "other/model",
      trustedrouter: { ...named.trustedrouter, endpoints: [{ ...endpoint, provider: "maple", privacy_tier: 3 }] },
    }
    const shown = confidentialModels({ data: [named, other, confidential] })
    const refreshed = confidentialModels(
      {
        data: [
          other,
          {
            ...named,
            trustedrouter: {
              ...named.trustedrouter,
              endpoints: [endpoint, { ...endpoint, provider: "privatemode", privacy_tier: 3 }],
            },
          },
          { ...confidential, trustedrouter: { ...confidential.trustedrouter, auto_candidates: [other.id, named.id] } },
        ],
      },
      shown,
    )
    expect(refreshed.get(named.id)).toMatchObject({ privacyTier: 4, providers: ["tinfoil"] })
    expect(refreshed.get("nyte/confidential")?.providers).toEqual(["tinfoil"])
    expect(refreshed.get(other.id)?.providers).toEqual(["maple"])
  })

  test("a chat-only selection cannot acquire tools on catalog refresh", () => {
    const chat = {
      ...named,
      trustedrouter: { ...named.trustedrouter, endpoints: [{ ...endpoint, supported_parameters: [] }] },
    }
    const shown = confidentialModels({ data: [chat] })
    const refreshed = confidentialModels({ data: [named] }, shown)
    const request = { model: named.id, tools: [{}] }

    expect(refreshed.get(named.id)).toMatchObject({ tools: false, providers: ["tinfoil"] })
    expect(confidentialRequest({ model: named.id }, refreshed).provider.only).toEqual(["tinfoil"])
    expect(() => confidentialRequest(request, refreshed)).toThrow("Tools are unavailable")
    expect(confidentialModels({ data: [named] }).get(named.id)?.tools).toBe(true)
  })

  test("no automatic downgrade when Trusted disappears; named models remain selectable", () => {
    const routes = confidentialModels({ data: [confidential, named] })
    expect(() => confidentialRequest({ model: CONFIDENTIAL_MODEL }, routes)).toThrow()
    expect(confidentialRequest({ model: named.id }, routes).model).toBe(named.id)
  })

  test("allows chat without inventing tools or combining capabilities across hosts", () => {
    const chat = {
      ...endpoint,
      provider: "maple",
      privacy_tier: 3,
      capabilities: { ...endpoint.capabilities, tools: false, vision: false },
      supported_parameters: ["max_tokens"],
    }

    const id = "benthecarman/inkling-2-small-uncensored"

    const routes = confidentialModels({
      data: [
        { id, trustedrouter: { ...named.trustedrouter, endpoints: [chat, { ...endpoint, provider_e2ee: false }] } },
        { ...named, trustedrouter: { ...named.trustedrouter, endpoints: [chat, endpoint] } },
      ],
    })

    expect(routes.get(id)).toEqual({ privacyTier: 3, tools: false, vision: false, providers: ["maple"] })
    expect(routes.get(named.id)?.privacyTier).toBe(4)
    expect(confidentialRequest({ model: id }, routes).provider.only).toEqual(["maple"])
    expect(routes.get(named.id)?.providers).toEqual(["tinfoil"])

    for (const patch of [{ tools: [{}] }, { tool_choice: "auto" }, { functions: [{}] }, { parallel_tool_calls: true }])
      expect(() => confidentialRequest({ model: id, ...patch }, routes)).toThrow()
  })

  test("rejects spoofed aliases and unverified or unrelated pools", () => {
    for (const id of ["nyte/auto", "nyte/trusted", "trustedrouter/trusted", "x/y:free", "x/y@host", "x/y/z"]) {
      expect(() => confidentialModels({ data: [{ ...named, id }] })).toThrow()
    }

    for (const changes of [
      { default_min_privacy_tier: 0 },
      { route_kind: "auto_pool" },
      { provider_e2ee: false },
      { auto_candidates: ["unknown/model"] },
    ]) {
      const pool = { ...confidential, trustedrouter: { ...confidential.trustedrouter, ...changes } }
      expect(confidentialModels({ data: [named, pool] }).has("nyte/confidential")).toBe(false)
    }
  })

  test("a verified aggregate cannot grant a weak, unverified or BYOK endpoint access", () => {
    for (const changes of [
      { privacy_tier: 2 },
      { privacy_tier: 5 },
      { privacy_tier: "4" },
      { usage_type: "BYOK" },
      { stores_content: true },
      { stores_content: null },
      { provider_zero_data_retention: false },
      { provider_e2ee: false },
      { provider_confidential_compute: false },
      { attested_gateway: false },
      { capabilities: { confidential: false } },
      { provider: "" },
    ]) {
      const route = { ...trusted.trustedrouter, ...named.trustedrouter, endpoints: [{ ...endpoint, ...changes }] }
      expect(() => confidentialModels({ data: [{ ...named, trustedrouter: route }] })).toThrow()
    }
  })

  for (const changes of [
    { provider_e2ee: false },
    { provider_confidential_compute: false },
    { provider_zero_data_retention: false },
    { prepaid_available: false },
    { supports_chat: false },
    { attested_gateway: false },
    { privacy_tier: 3 },
    { privacy_tier: 5 },
    { privacy_tier: "4" },
    { required_privacy_tier: 3 },
    { aliases: ["nyte/confidential"] },
    { route_kind: "model" },
    { internal_only: true },
    { configuration_hidden: true },
  ]) {
    test(`rejects invalid trusted pool ${JSON.stringify(changes)}`, () => {
      expect(() =>
        confidentialModels({ data: [{ ...trusted, trustedrouter: { ...trusted.trustedrouter, ...changes } }] }),
      ).toThrow()
    })
  }

  test("fails closed when there is no eligible route", () => {
    expect(() => confidentialModels({ error: "unavailable" })).toThrow()
    expect(() => confidentialModels({ data: [] })).toThrow()
    expect(() => confidentialModels({ data: [{ ...trusted, supported_parameters: [] }] })).toThrow()
  })

  test("preserves explicit fallback refusals", () => {
    for (const patch of [{ allow_fallbacks: false }, { provider: { allow_fallbacks: false } }]) {
      const body = confidentialRequest({ model: CONFIDENTIAL_MODEL, ...patch }, trustedOnly)
      expect(body.allow_fallbacks).toBe(false)
    }
  })

  test("enforces privacy even when request asks for weaker settings", () => {
    const tools = [{ type: "function", function: { name: "read_file" } }]

    const body = confidentialRequest(
      {
        model: CONFIDENTIAL_MODEL,
        tools,
        provider: { min_privacy: "none", data_collection: "allow", only: ["other"] },
      },
      trustedOnly,
    )

    expect(body.provider).toEqual({
      min_privacy: "confidential",
      data_collection: "deny",
      order: ["tinfoil", "privatemode"],
      only: ["tinfoil", "privatemode"],
    })
    expect(body).not.toHaveProperty("store")
    expect(body.tools).toEqual(tools)
  })
  test("only Responses carries store=false, never Chat Completions", () => {
    const input = { model: CONFIDENTIAL_MODEL, store: false }
    const allowed = trustedOnly
    expect(confidentialRequest(input, allowed)).not.toHaveProperty("store")
    expect(confidentialRequest(input, allowed, true).store).toBe(false)
  })

  for (const patch of [
    { model: "openai/gpt-test" },
    { models: ["other"] },
    { store: true },
    { previous_response_id: "secret" },
    { conversation: "old" },
    { background: true },
    { base_url: "https://other.test" },
  ]) {
    test(`rejects request override ${JSON.stringify(patch)}`, () => {
      expect(() => confidentialRequest({ model: CONFIDENTIAL_MODEL, ...patch }, trustedOnly)).toThrow()
    })
  }
})
