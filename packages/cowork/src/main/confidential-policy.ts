import { Schema } from "effect"

export const CONFIDENTIAL_MODEL = "nyte/trusted"

const JsonRecord = Schema.Record(Schema.String, Schema.Json)

function record(value: unknown): Record<string, Schema.Json> {
  return Schema.is(JsonRecord)(value) ? value : {}
}

type Route = {
  context?: number
  output?: number
  privacyTier: 3 | 4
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

function namedRoute(route: Record<string, Schema.Json>, shown?: Route): Route | undefined {
  if (!Array.isArray(route.endpoints)) return

  // Aggregate metadata may describe a different host than the one with tools.
  const endpoints = route.endpoints.flatMap((value) => {
    const endpoint = record(value)
    const capabilities = record(endpoint.capabilities)
    const provider = endpoint.provider

    if (
      endpoint.usage_type !== "Credits" ||
      !verified(endpoint) ||
      capabilities.confidential !== true ||
      !Schema.is(Schema.String)(provider) ||
      !/^[a-z0-9][a-z0-9_-]*$/.test(provider) ||
      (shown && (!shown.providers.includes(provider) || (shown.privacyTier === 4 && endpoint.privacy_tier !== 4)))
    )
      return []

    return [
      {
        provider,
        trusted: endpoint.privacy_tier === 4,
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
    privacyTier: eligible.every((endpoint) => endpoint.trusted) ? 4 : 3,
    tools,
    vision: eligible.every((endpoint) => endpoint.vision),
    ...(eligible.every((endpoint) => endpoint.effort) ? { effort: true as const } : {}),
    providers: preferred(eligible.map((endpoint) => endpoint.provider)),
  }
}

// The picker is fixed for the lifetime of the engine. Refreshes can revoke a
// route but must not silently enable tools, expand the displayed providers or lower its tier.
export function confidentialModels(payload: unknown, presented?: ConfidentialRoutes): ConfidentialRoutes {
  const data = record(payload).data

  if (!Array.isArray(data)) throw new Error("Confidential model catalog unavailable")

  const models = new Map<string, Route>()
  let confidential: Schema.Json[] = []
  let poolLimits: Pick<Route, "context" | "output"> = {}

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
      const eligible = namedRoute(route, presented?.get(id))

      if (eligible) models.set(id, { ...eligible, ...limits(model) })
      continue
    }

    if (!verified(route) || !supportsTools(model) || !Array.isArray(route.aliases)) continue

    if (
      (!presented || presented.has(CONFIDENTIAL_MODEL)) &&
      id === "trustedrouter/trusted" &&
      route.aliases.includes(CONFIDENTIAL_MODEL) &&
      route.route_kind === "trusted_pool" &&
      route.required_privacy_tier === 4 &&
      route.privacy_tier === 4
    ) {
      models.set(CONFIDENTIAL_MODEL, {
        ...limits(model),
        privacyTier: 4,
        tools: true,
        vision: false,
        providers: ["tinfoil", "privatemode"],
      })
    }

    if (
      id === "trustedrouter/confidential" &&
      route.aliases.includes("nyte/confidential") &&
      route.route_kind === "e2e_pool" &&
      route.default_min_privacy_tier === 3 &&
      Array.isArray(route.auto_candidates)
    ) {
      confidential = route.auto_candidates
      poolLimits = limits(model)
    }
  }

  const pool = presented?.get("nyte/confidential")
  const providers = preferred(
    confidential.flatMap((id) => {
      const route = Schema.is(Schema.String)(id) ? models.get(id) : undefined

      return route?.tools && id !== CONFIDENTIAL_MODEL ? route.providers : []
    }),
  ).filter((provider) => !presented || pool?.providers.includes(provider))

  if (providers.length) models.set("nyte/confidential", { ...poolLimits, privacyTier: 3, tools: true, vision: false, providers })

  if (!models.size) throw new Error("No verified chat models available")

  return models
}

export function confidentialRequest(
  value: unknown,
  models: ConfidentialRoutes,
  responses = false,
): Record<string, Schema.Json> & {
  provider: { min_privacy: "confidential"; data_collection: "deny"; only: string[]; order: string[] }
} {
  const body = record(value)
  const route = Schema.is(Schema.String)(body.model) ? models.get(body.model) : undefined

  if (!route) throw new Error("Select an available Trusted or Confidential model")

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
      min_privacy: "confidential",
      data_collection: "deny",
      order: route.providers,
      only: route.providers,
    },
  }
}
