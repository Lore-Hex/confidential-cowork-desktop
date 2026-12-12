import { describe, expect, test } from "bun:test"
import { CONFIDENTIAL_MODEL, confidentialModels, confidentialRequest } from "./confidential-policy"

const trusted = {
  id: "trustedrouter/trusted",
  supported_parameters: ["tools"],
  trustedrouter: {
    aliases: ["nyte/trusted"],
    route_kind: "trusted_pool",
    supports_chat: true,
    prepaid_available: true,
    attested_gateway: true,
    required_privacy_tier: 4,
    privacy_tier: 4,
    provider_e2ee: true,
    provider_confidential_compute: true,
    provider_zero_data_retention: true,
  },
}

describe("confidential model boundary", () => {
  test("only the trusted alias is exposed, even alongside tier-4 named models", () => {
    expect(CONFIDENTIAL_MODEL).toBe("nyte/trusted")
    const named = { ...trusted, id: "moonshotai/kimi-k3" }

    expect([...confidentialModels({ data: [trusted, named] })]).toEqual(["nyte/trusted"])

    for (const model of ["nyte/auto", "nyte/confidential", "trustedrouter/trusted", named.id]) {
      expect(() => confidentialRequest({ model }, new Set([model, CONFIDENTIAL_MODEL]))).toThrow()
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

  test("fails closed without a tool-capable trusted pool", () => {
    expect(() => confidentialModels({ error: "unavailable" })).toThrow()
    expect(() => confidentialModels({ data: [] })).toThrow()
    expect(() => confidentialModels({ data: [{ ...trusted, supported_parameters: [] }] })).toThrow()
  })

  test("preserves explicit fallback refusals", () => {
    for (const patch of [{ allow_fallbacks: false }, { provider: { allow_fallbacks: false } }]) {
      const body = confidentialRequest({ model: CONFIDENTIAL_MODEL, ...patch }, new Set([CONFIDENTIAL_MODEL]))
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
      new Set([CONFIDENTIAL_MODEL]),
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
    const allowed = new Set([CONFIDENTIAL_MODEL])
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
      expect(() =>
        confidentialRequest({ model: CONFIDENTIAL_MODEL, ...patch }, new Set([CONFIDENTIAL_MODEL])),
      ).toThrow()
    })
  }
})
