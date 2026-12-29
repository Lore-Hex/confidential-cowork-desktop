import { describe, expect, test } from "bun:test"
import { ConfidentialConfig } from "../../src/config/confidential"

const capability = {
  baseURL: "http://127.0.0.1:43210/v1",
  token: "x".repeat(64),
  models: [{ id: "nyte/trusted", tools: true, vision: false }],
}

describe("confidential V2 configuration", () => {
  test("lower tiers require explicit opt-in and show accurate route badges", () => {
    const route = (id: string, privacyTier: number) => ({
      id,
      privacyTier,
      providers: ["example"],
      tools: true,
      vision: false,
    })
    const models = [
      route("nyte/auto", 0),
      route("fixture/no-store", 1),
      route("nyte/zdr", 2),
      route("nyte/confidential", 3),
    ]
    const config = (privacy?: string, start = 0) =>
      ConfidentialConfig.document(JSON.stringify({ ...capability, privacy, models: models.slice(start) })).info
    expect(() => config()).toThrow()
    expect(() => config("unknown")).toThrow()
    expect(() => config("zdr", 1)).toThrow()
    expect(() => config("confidential", 2)).toThrow()
    expect(String(config("zdr", 2).model?.model)).toBe("nyte/zdr")
    const open = config("open")
    expect(String(open.model?.model)).toBe("nyte/auto")
    const picker = open.providers!.trustedrouter.models!
    expect(picker["nyte/auto"].name).toBe("nyte/auto · Open · example")
    expect(picker["nyte/zdr"].name).toBe("nyte/zdr · ZDR · example")
    expect(picker["fixture/no-store"].name).toBe("fixture/no-store · No storage · example")
    expect(() =>
      ConfidentialConfig.document(
        JSON.stringify({ ...capability, privacy: "open", models: [route("nyte/confidential", 0)] }),
      ),
    ).toThrow()
  })

  test("live windows take precedence over bundled limits without changing output safeguards", () => {
    const maple = "benthecarman/deepseek-v4.1-flash-1214-uncensored"
    const model = { id: maple, tools: true, vision: false }
    const bundled = ConfidentialConfig.document(JSON.stringify({ ...capability, models: [model] }))
    expect(bundled.info.providers!.trustedrouter.models![maple].limit).toEqual({ context: 1048576, output: 8192 })

    const models = [
      { ...model, context: 65536, output: 4096 },
      { ...model, id: "fixture/new-model", context: 524288, output: 32768 },
      { ...model, id: "fixture/small-model", context: 2048 },
    ]
    const { info } = ConfidentialConfig.document(JSON.stringify({ ...capability, models }))
    const routes = info.providers!.trustedrouter.models!
    expect(routes[maple].limit).toEqual({ context: 65536, output: 4096 })
    expect(routes["fixture/new-model"].limit).toEqual({ context: 524288, output: 8192 })
    expect(routes["fixture/small-model"].limit).toEqual({ context: 2048, output: 2048 })
  })

  test("stock picker badges and hosts reflect the supplied live route", () => {
    const models = [
      { ...capability.models[0], privacyTier: 4, providers: ["tinfoil", "privatemode"] },
      { id: "fixture/chat", tools: false, vision: false, privacyTier: 3, providers: ["maple"] },
    ]
    const { info } = ConfidentialConfig.document(JSON.stringify({ ...capability, models }))
    const routes = info.providers!.trustedrouter.models!
    expect(routes["nyte/trusted"].name).toBe("nyte/trusted · Trusted · tinfoil, privatemode")
    expect(routes["fixture/chat"].name).toBe("fixture/chat · Verified/Confidential · maple · Chat only")
    expect(routes["nyte/trusted"].variants).toEqual([])
    expect(routes["nyte/trusted"].capabilities?.reasoning).toEqual({ supported: false })
  })

  test("catalog metadata does not add models outside the live allowlist", () => {
    const { info } = ConfidentialConfig.document(JSON.stringify(capability))
    expect(info.providers!.trustedrouter.models).not.toHaveProperty("openuncensored/inkling-2-mini-uncensored")
  })

  test("picker uses the live capabilities and defaults to Confidential regardless of list order", () => {
    const models = [
      { id: "nyte/confidential", tools: true, vision: false },
      { id: "benthecarman/inkling-2-small-uncensored", tools: false, vision: false },
      { id: "moonshotai/kimi-k3", tools: true, vision: true },
      ...capability.models,
    ]
    const { info } = ConfidentialConfig.document(JSON.stringify({ ...capability, models }))
    const picker = info.providers!.trustedrouter.models!
    expect(Object.keys(picker)).toEqual(models.map(({ id }) => id))
    expect(String(info.model?.model)).toBe("nyte/confidential")
    expect(picker["nyte/confidential"].name).toBe("NYTE Confidential (automatic)")
    expect(picker[models[1].id].capabilities).toMatchObject({ tools: false, input: ["text"] })
    expect(picker[models[2].id].capabilities).toMatchObject({ tools: true, input: ["text", "image"] })
  })

  test("rejects duplicate IDs, invalid aliases and incomplete capabilities", () => {
    const trusted = capability.models[0]
    for (const models of [
      [trusted, trusted],
      [{ ...trusted, tools: false }],
      [{ id: "a/b" }],
      ...["nyte/auto", "trustedrouter/trusted", "a/b@host", "x/y:free"].map((id) => [{ ...trusted, id }]),
    ]) {
      expect(() => ConfidentialConfig.document(JSON.stringify({ ...capability, models }))).toThrow()
    }
  })
  test("defines only the bridge provider and explicit tool approval", () => {
    const { info } = ConfidentialConfig.document(JSON.stringify(capability))
    expect(Object.keys(info.providers!)).toEqual(["trustedrouter"])
    expect(info.providers!.trustedrouter.name).toBe("NYTE TrustedRouter")
    expect(info.providers!.trustedrouter.settings!.baseURL).toBe(capability.baseURL)
    expect(info.providers!.trustedrouter.package).toBe("@opencode/ai/providers/openai-compatible")
    expect(Object.keys(info.providers!.trustedrouter.models!)).toEqual(["nyte/trusted"])
    expect(String(info.model?.providerID)).toBe("trustedrouter")
    expect(String(info.model?.model)).toBe("nyte/trusted")
    expect(info.permissions).toEqual([{ action: "*", resource: "*", effect: "ask" }])
    expect(info.share).toBe("disabled")
    expect(info.update).toBe("disable")
    expect(info.warming).toBe(false)
    expect(info.plugins).toEqual([])
    expect(info.mcp).toEqual({})
  })

  test.each([
    "https://api.trustedrouter.com/v1",
    "http://localhost:43210/v1",
    "http://0.0.0.0:43210/v1",
    "http://127.0.0.1/v1",
    "http://u:p@127.0.0.1:43210/v1",
    "http://127.0.0.1:43210/v1?q=1",
    "http://127.0.0.1:43210/v1#x",
    "http://127.0.0.1:43210/",
    "file:///v1",
  ])("rejects unowned endpoint %s", (baseURL) => {
    expect(() => ConfidentialConfig.document(JSON.stringify({ ...capability, baseURL }))).toThrow()
  })

  test.each([
    { token: "short" },
    { models: [] },
    { models: ["other/model"] },
    { models: [...capability.models, "bad\nmodel"] },
  ])("fails closed for malformed capability %j", (patch) => {
    expect(() => ConfidentialConfig.document(JSON.stringify({ ...capability, ...patch }))).toThrow()
  })

  test("caller cannot inject provider settings or plugin declarations", () => {
    const { info } = ConfidentialConfig.document(
      JSON.stringify({
        ...capability,
        plugins: ["evil"],
        providers: { openai: {} },
        permissions: [{ effect: "allow" }],
      }),
    )
    expect(Object.keys(info.providers!)).toEqual(["trustedrouter"])
    expect(info.plugins).toEqual([])
    expect(info.permissions![0].effect).toBe("ask")
  })
})
