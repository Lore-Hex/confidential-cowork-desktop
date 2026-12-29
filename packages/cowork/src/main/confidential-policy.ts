import { Schema } from "effect"

export const CONFIDENTIAL_MODEL = "nyte/confidential"
export const TRUSTED_MODEL = "nyte/trusted"
export type PrivacyMode = "confidential" | "zdr" | "open"
type Tier = 0 | 1 | 2 | 3 | 4

export function privacyMode(value: unknown): PrivacyMode {
  return value === "open" || value === "zdr" ? value : "confidential"
}

const floor = { confidential: 3, zdr: 2, open: 0 } as const
const pools = [
  { id: CONFIDENTIAL_MODEL, source: "trustedrouter/confidential", kind: "e2e_pool", tier: 3 },
  { id: "nyte/zdr", source: "trustedrouter/zdr", kind: "zdr_pool", tier: 2 },
  { id: "nyte/auto", source: "trustedrouter/auto", kind: "auto_pool", tier: 0 },
] as const

const JsonRecord = Schema.Record(Schema.String, Schema.Json)

function record(value: unknown): Record<string, Schema.Json> {
  return Schema.is(JsonRecord)(value) ? value : {}
}

type Route = {
  context?: number
  output?: number
  privacyTier: Tier
  tools: boolean
  vision: boolean
  effort?: true
  providers: string[]
}

export type ConfidentialRoutes = ReadonlyMap<string, Route>

function tokens(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined
}

function limits(model: Record<string, Schema.Json>) {
  const top = record(model.top_provider)
  return {
    context: tokens(model.context_length) ?? tokens(top.context_length),
    output: tokens(top.max_completion_tokens),
  }
}

function verified(route: Record<string, Schema.Json>) {
  return (
    (route.privacy_tier === 3 || route.privacy_tier === 4) &&
    route.attested_gateway === true &&
    route.provider_e2ee === true &&
    route.provider_confidential_compute === true &&
    route.provider_zero_data_retention === true &&
    route.stores_content === false
  )
}

function supportsTools(model: Record<string, Schema.Json>) {
  return Array.isArray(model.supported_parameters) && model.supported_parameters.includes("tools")
}

function preferred(providers: string[]) {
  const order = ["tinfoil", "maple"]
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length)

  return [...new Set(providers)].sort((a, b) => rank(a) - rank(b))
}

function endpointTier(endpoint: Record<string, Schema.Json>): Tier | undefined {
  if (endpoint.attested_gateway !== true) return
  const tier = endpoint.privacy_tier
  if (tier === 0) return 0
  if (endpoint.stores_content !== false) return
  if (tier === 1) return 1
  if (tier === 2 && endpoint.provider_zero_data_retention === true) return 2
  if ((tier === 3 || tier === 4) && verified(endpoint) && record(endpoint.capabilities).confidential === true)
    return tier
  return
}

function namedRoute(route: Record<string, Schema.Json>, minimum: Tier, shown?: Route): Route | undefined {
  if (!Array.isArray(route.endpoints)) return

  // Aggregate metadata may describe a different host than the one with tools.
  const endpoints = route.endpoints.flatMap((value) => {
    const endpoint = record(value)
    const capabilities = record(endpoint.capabilities)
    const provider = endpoint.provider
    const tier = endpointTier(endpoint)

    if (
      endpoint.usage_type !== "Credits" ||
      tier === undefined ||
      tier < minimum ||
      !Schema.is(Schema.String)(provider) ||
      !/^[a-z0-9][a-z0-9_-]*$/.test(provider) ||
      (shown && (!shown.providers.includes(provider) || tier < shown.privacyTier))
    )
      return []

    return [
      {
        provider,
        tier,
        tools: shown?.tools !== false && capabilities.tools === true && supportsTools(endpoint),
        effort:
          (!shown || shown.effort === true) &&
          Array.isArray(endpoint.supported_parameters) &&
          endpoint.supported_parameters.includes("reasoning_effort"),
        vision: capabilities.vision === true,
      },
    ]
  })

  if (!endpoints.length) return
  const tools = endpoints.some((endpoint) => endpoint.tools)
  const eligible = endpoints.filter((endpoint) => endpoint.tools === tools)

  return {
    // A badge describes the entire selectable route, including allowed retries.
    privacyTier: eligible.reduce<Tier>((min, endpoint) => (endpoint.tier < min ? endpoint.tier : min), 4),
    tools,
    vision: eligible.every((endpoint) => endpoint.vision),
    ...(eligible.every((endpoint) => endpoint.effort) ? { effort: true as const } : {}),
    providers: preferred(eligible.map((endpoint) => endpoint.provider)),
  }
}

// The picker is fixed for the lifetime of the engine. Refreshes can revoke a
// route but must not silently enable tools, expand the displayed providers or lower its tier.
export function confidentialModels(
  payload: unknown,
  presented?: ConfidentialRoutes,
  mode: PrivacyMode = "confidential",
): ConfidentialRoutes {
  const data = record(payload).data
  const minimum = floor[privacyMode(mode)]

  if (!Array.isArray(data)) throw new Error("TrustedRouter model catalog unavailable")

  const models = new Map<string, Route>()
  const named = new Map<string, Record<string, Schema.Json>>()
  const automatic = new Map<string, { candidates: Schema.Json[]; limits: ReturnType<typeof limits> }>()

  for (const value of data) {
    const model = record(value)
    const route = record(model.trustedrouter)
    const id = model.id

    if (
      !Schema.is(Schema.String)(id) ||
      route.supports_chat !== true ||
      route.internal_only === true ||
      route.configuration_hidden === true ||
      route.synthetic_monitor === true ||
      route.prepaid_available !== true
    )
      continue

    if (route.route_kind === "model") {
      if (id.length > 256 || !/^(?!(?:trustedrouter|nyte)\/)[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/i.test(id))
        continue
      if (presented && !presented.has(id)) continue
      const eligible = namedRoute(route, minimum, presented?.get(id))

      if (eligible?.tools) named.set(id, route)
      if (eligible) models.set(id, { ...eligible, ...limits(model) })
      continue
    }

    if (!supportsTools(model) || !Array.isArray(route.aliases)) continue

    if (
      (!presented || presented.has(TRUSTED_MODEL)) &&
      id === "trustedrouter/trusted" &&
      route.aliases.includes(TRUSTED_MODEL) &&
      route.route_kind === "trusted_pool" &&
      route.required_privacy_tier === 4 &&
      route.privacy_tier === 4 &&
      verified(route)
    ) {
      models.set(TRUSTED_MODEL, {
        ...limits(model),
        privacyTier: 4,
        tools: true,
        vision: false,
        providers: ["tinfoil", "privatemode"],
      })
    }

    const pool = pools.find((entry) => entry.source === id)
    if (
      !pool ||
      pool.tier < minimum ||
      !route.aliases.includes(pool.id) ||
      route.route_kind !== pool.kind ||
      route.default_min_privacy_tier !== pool.tier ||
      !Array.isArray(route.auto_candidates) ||
      (pool.tier === 3 && !verified(route))
    )
      continue
    automatic.set(pool.id, { candidates: route.auto_candidates, limits: limits(model) })
  }

  // Derive each pool from its own floor. The Open picker can contain a model
  // with both a retaining host and a confidential host; never mix their grants.
  for (const { id, tier } of pools) {
    const pool = automatic.get(id)
    const shown = presented?.get(id)
    if (!pool || (presented && !shown)) continue
    const providers = preferred(
      pool.candidates.flatMap((candidate) => {
        if (typeof candidate !== "string") return []
        const route = named.get(candidate)
        const allowed = route && namedRoute(route, tier, presented?.get(candidate))
        return allowed?.tools ? allowed.providers : []
      }),
    ).filter((provider) => !shown || shown.providers.includes(provider))
    if (providers.length) models.set(id, { ...pool.limits, privacyTier: tier, tools: true, vision: false, providers })
  }

  if (!models.size) throw new Error("No eligible TrustedRouter chat models available")

  return models
}

export function confidentialRequest(
  value: unknown,
  models: ConfidentialRoutes,
  responses = false,
): Record<string, Schema.Json> & {
  provider: {
    min_privacy: PrivacyMode | "no_store"
    data_collection: "deny" | "allow"
    usage: "credits"
    only: string[]
    order: string[]
  }
} {
  const body = record(value)
  const route = Schema.is(Schema.String)(body.model) ? models.get(body.model) : undefined

  if (!route) throw new Error("Select an available TrustedRouter model")

  if (
    !route.tools &&
    (body.tools !== undefined ||
      body.tool_choice !== undefined ||
      body.functions !== undefined ||
      body.function_call !== undefined ||
      body.parallel_tool_calls !== undefined)
  )
    throw new Error("Tools are unavailable on this model")

  if (body.store === true || body.previous_response_id || body.conversation || body.background === true)
    throw new Error("Stored inference is unavailable")

  if (body.models !== undefined || body.route !== undefined || body.base_url !== undefined)
    throw new Error("Routing overrides are unavailable")
  const { store, ...stateless } = body
  // Old sessions can carry a saved effort variant even after a catalog downgrade.
  if (!route.effort) delete stateless.reasoning_effort
  const noFallback = body.allow_fallbacks === false || record(body.provider).allow_fallbacks === false

  if (responses) stateless.store = false

  if (noFallback) stateless.allow_fallbacks = false

  return {
    ...stateless,
    provider: {
      // The confidential hostname checks this literal before authorization.
      // The nyte/trusted alias independently enforces tier 4, including retries.
      min_privacy: (["open", "no_store", "zdr", "confidential", "confidential"] as const)[route.privacyTier],
      data_collection: route.privacyTier === 0 ? "allow" : "deny",
      usage: "credits",
      order: route.providers,
      only: route.providers,
    },
  }
}
