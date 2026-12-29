import { expect, test } from "bun:test"
import { startConfidentialBridge } from "./confidential-bridge"
import { confidentialModels, confidentialRequest, privacyMode } from "./confidential-policy"
import { confidentialEnvironment } from "./confidential-runtime"

function endpoint(provider: string, tier: number) {
  return {
    provider,
    usage_type: "Credits",
    privacy_tier: tier,
    attested_gateway: true,
    stores_content: tier === 0,
    provider_zero_data_retention: tier >= 2,
    provider_e2ee: tier >= 3,
    provider_confidential_compute: tier >= 3,
    capabilities: { confidential: tier >= 3, tools: true },
    supported_parameters: ["tools"],
  }
}

const chat = { supports_chat: true, prepaid_available: true }
const open = endpoint("regular", 0)
const zdr = endpoint("retention-free", 2)
const verified = endpoint("maple", 3)
function model(id: string, ...endpoints: ReturnType<typeof endpoint>[]) {
  return { id, trustedrouter: { ...chat, route_kind: "model", endpoints } }
}
function pool(name: string, kind: string, tier: number) {
  return {
    id: "trustedrouter/" + name,
    supported_parameters: ["tools"],
    trustedrouter: {
      ...chat,
      ...verified,
      route_kind: kind,
      aliases: ["nyte/" + name],
      default_min_privacy_tier: tier,
      auto_candidates: ["fixture/mixed"],
    },
  }
}
const catalog = {
  data: [
    model("fixture/open", open),
    model("fixture/no-store", endpoint("nostore", 1)),
    model("fixture/zdr", zdr),
    model("fixture/verified", verified),
    model("fixture/mixed", open, zdr, verified),
    pool("auto", "auto_pool", 0),
    pool("zdr", "zdr_pool", 2),
    pool("confidential", "e2e_pool", 3),
  ],
}

test("missing or unrecognized preferences never opt in, and history is isolated", () => {
  for (const invalid of [undefined, null, false, "OPEN", "open ", { mode: "open" }])
    expect(privacyMode(invalid)).toBe("confidential")
  const original = confidentialEnvironment("/profile", "fixture")
  expect(original.XDG_DATA_HOME).toBe("/profile/data")
  for (const mode of ["open", "zdr"] as const) {
    const env = confidentialEnvironment("/profile", "fixture", mode)
    for (const key of ["XDG_DATA_HOME", "XDG_CONFIG_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME"] as const)
      expect(env[key]).toStartWith("/profile/modes/" + mode + "/")
  }
})

test("the minimum applies to every provider in a mixed route, including the stronger pools in Open", () => {
  const normal = confidentialModels(catalog)
  expect([...normal.keys()]).toEqual(["fixture/verified", "fixture/mixed", "nyte/confidential"])
  const strict = confidentialModels(catalog, undefined, "zdr")
  expect([...strict.keys()]).toEqual([
    "fixture/zdr",
    "fixture/verified",
    "fixture/mixed",
    "nyte/confidential",
    "nyte/zdr",
  ])
  const all = confidentialModels(catalog, undefined, "open")
  expect(all.size).toBe(8)
  for (const routes of [normal, strict, all]) expect(routes.get("nyte/confidential")?.providers).toEqual(["maple"])
  for (const routes of [strict, all]) expect(routes.get("nyte/zdr")?.providers).toEqual(["maple", "retention-free"])
  expect(all.get("nyte/auto")?.providers).toEqual(["maple", "regular", "retention-free"])
  expect(all.get("fixture/mixed")?.privacyTier).toBe(0)
  expect(strict.get("fixture/mixed")?.privacyTier).toBe(2)
  expect(normal.get("fixture/mixed")?.privacyTier).toBe(3)
  expect(confidentialRequest({ model: "fixture/no-store" }, all).provider.min_privacy).toBe("no_store")
})

test("Open cannot grant malformed, BYOK or mislabelled routes or lower the tier on refresh", () => {
  for (const route of [
    { ...open, usage_type: "BYOK" },
    { ...open, attested_gateway: false },
    { ...open, privacy_tier: 5 },
    { ...zdr, stores_content: true },
    { ...zdr, provider_zero_data_retention: false },
    { ...verified, provider_e2ee: false },
  ]) {
    expect(() => confidentialModels({ data: [model("fixture/invalid", route)] }, undefined, "open")).toThrow()
  }
  const shown = confidentialModels(catalog, undefined, "open")
  const changed = {
    data: [model("fixture/zdr", endpoint(zdr.provider, 0), endpoint("new", 2)), model("fixture/open", open)],
  }
  const refreshed = confidentialModels(changed, shown, "open")
  expect([...refreshed.keys()]).toEqual(["fixture/open"])
  expect(() => confidentialRequest({ model: "fixture/zdr" }, refreshed)).toThrow()
})

for (const privacy of ["open", "zdr", "confidential"] as const) {
  test(
    privacy + " pins the SDK origin and floor, rejects out-of-mode calls and never retries another origin",
    async () => {
      const posts: { origin: string; model: string; floor: string; collection: string }[] = []
      const standard = "https://api.trustedrouter.com"
      const secure = "https://api.confidential.trustedrouter.com"
      const bridge = await startConfidentialBridge({
        privacy,
        readKey: async () => "fixture",
        fetch: async (input, init) => {
          const url = new URL(String(input))
          if (url.pathname === "/v1/models") {
            expect(url.origin).toBe(privacy === "confidential" ? secure : standard)
            return Response.json(catalog)
          }
          const { model, provider } = JSON.parse(String(init?.body))
          posts.push({ origin: url.origin, model, floor: provider.min_privacy, collection: provider.data_collection })
          return Response.json({}, { status: 503 })
        },
      })
      try {
        for (const model of ["fixture/open", "fixture/zdr", "nyte/confidential"]) {
          const response = await fetch(bridge.url + "/chat/completions", {
            method: "POST",
            headers: { authorization: "Bearer " + bridge.token },
            body: JSON.stringify({ model, messages: [], provider: { min_privacy: "open", only: ["unknown"] } }),
          })
          await response.text()
          expect(response.ok).toBe(false)
        }
        expect(posts).toEqual([
          ...(privacy === "open"
            ? [{ origin: standard, model: "fixture/open", floor: "open", collection: "allow" }]
            : []),
          ...(privacy !== "confidential"
            ? [{ origin: standard, model: "fixture/zdr", floor: "zdr", collection: "deny" }]
            : []),
          { origin: secure, model: "nyte/confidential", floor: "confidential", collection: "deny" },
        ])
      } finally {
        await bridge.stop()
      }
    },
  )
}
