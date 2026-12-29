export * as ConfidentialConfig from "./confidential.js"

import { Schema } from "effect"
import { Document, Info } from "@opencode/schema/config"
import catalog from "./trustedrouter-catalog.json"

const modes = {
  confidential: { floor: 3, model: "nyte/confidential" },
  zdr: { floor: 2, model: "nyte/zdr" },
  open: { floor: 0, model: "nyte/auto" },
} as const
const badges = ["Open", "No storage", "ZDR", "Verified/Confidential", "Trusted"]
const automatic: Record<string, string> = {
  "nyte/trusted": "NYTE Trusted (automatic)",
  "nyte/confidential": "NYTE Confidential (automatic)",
  "nyte/zdr": "NYTE ZDR (automatic)",
  "nyte/auto": "NYTE Open (automatic)",
}
const poolTiers: Record<string, number> = { "nyte/trusted": 4, "nyte/confidential": 3, "nyte/zdr": 2, "nyte/auto": 0 }
const metadata: Record<string, { name: string; context?: number; output?: number }> = catalog
const Tokens = Schema.Int.check(Schema.isGreaterThan(0))

function limits(id: string, live: { context?: number; output?: number }) {
  const key = Object.hasOwn(automatic, id) ? id.replace("nyte/", "trustedrouter/") : id
  const context = live.context ?? metadata[key]?.context ?? 32000
  return { context, output: Math.min(live.output ?? metadata[key]?.output ?? 8192, context, 8192) }
}

const Input = Schema.Struct({
  privacy: Schema.optional(Schema.Literals(["confidential", "zdr", "open"])),
  baseURL: Schema.String,
  token: Schema.String,
  models: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      context: Schema.optional(Tokens),
      output: Schema.optional(Tokens),
      tools: Schema.Boolean,
      vision: Schema.Boolean,
      effort: Schema.optional(Schema.Boolean),
      privacyTier: Schema.optional(Schema.Literals([0, 1, 2, 3, 4])),
      providers: Schema.optional(Schema.Array(Schema.String)),
    }),
  ),
})

// Capture once, before tools can mutate their inherited environment. This is a
// capability for the local bridge, never the user's TrustedRouter credential.
const captured = process.env.TRCC_CONFIG
export const enabled = captured !== undefined
if (enabled) delete process.env.TRCC_CONFIG

export function document(value: string) {
  const input = Schema.decodeUnknownSync(Schema.fromJsonString(Input))(value)
  const mode = modes[input.privacy ?? "confidential"]
  const url = new URL(input.baseURL)
  if (
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    !url.port ||
    url.pathname !== "/v1" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^[A-Za-z0-9_-]{32,256}$/.test(input.token) ||
    input.models.length === 0 ||
    input.models.length > 10000 ||
    new Set(input.models.map(({ id }) => id)).size !== input.models.length ||
    input.models.some(({ id, tools, privacyTier, providers }) => {
      if (privacyTier !== undefined && privacyTier < mode.floor) return true
      if (mode.floor < 3 && (privacyTier === undefined || !providers?.length)) return true
      if (Object.hasOwn(automatic, id))
        return !tools || poolTiers[id] < mode.floor || (privacyTier !== undefined && privacyTier !== poolTiers[id])
      return id.length > 256 || !/^(?!(?:trustedrouter|nyte)\/)[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/i.test(id)
    })
  )
    throw new Error("Invalid confidential runtime capability")

  const model = input.models.some(({ id }) => id === mode.model) ? mode.model : "nyte/trusted"
  const info = Schema.decodeUnknownSync(Info)({
    model: { providerID: "trustedrouter", model },
    update: "disable",
    share: "disabled",
    warming: false,
    plugins: [],
    mcp: {},
    permissions: [{ action: "*", resource: "*", effect: "ask" }],
    policies: [
      { action: "provider.use", resource: "*", effect: "deny" },
      { action: "provider.use", resource: "trustedrouter", effect: "allow" },
    ],
    providers: {
      trustedrouter: {
        name: "NYTE TrustedRouter",
        env: [],
        package: "@opencode/ai/providers/openai-compatible",
        settings: { baseURL: url.href, apiKey: input.token, provider: "trustedrouter" },
        models: Object.fromEntries(
          input.models.map(({ id, tools, vision, privacyTier, providers, effort, context, output }) => [
            id,
            {
              modelID: id,
              name:
                privacyTier !== undefined && providers?.length
                  ? [
                      Object.hasOwn(automatic, id) ? id : (metadata[id]?.name ?? id),
                      badges[privacyTier],
                      providers.join(", "),
                      ...(!tools ? ["Chat only"] : []),
                    ].join(" · ")
                  : (automatic[id] ?? metadata[id]?.name ?? id),
              // Do not inherit an effort control just because a model's family supports it.
              ...(effort ? {} : { variants: [] }),
              capabilities: {
                tools,
                input: vision ? ["text", "image"] : ["text"],
                ...(effort ? {} : { reasoning: { supported: false } }),
              },
              limit: limits(id, { context, output }),
            },
          ]),
        ),
      },
    },
  })
  return new Document({ type: "document", info })
}

export function current() {
  if (captured === undefined) return undefined
  return (cached ??= document(captured))
}

let cached: Document | undefined

export function allows(providerID: string, modelID: string) {
  if (!enabled) return true
  return providerID === "trustedrouter" && Object.hasOwn(current()!.info.providers!.trustedrouter.models!, modelID)
}
