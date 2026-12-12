import { Schema } from "effect"

export const CONFIDENTIAL_MODEL = "nyte/trusted"

const JsonRecord = Schema.Record(Schema.String, Schema.Json)

function record(value: Schema.Json | undefined): Record<string, Schema.Json> {
  return Schema.is(JsonRecord)(value) ? value : {}
}

export function confidentialModels(payload: Schema.Json) {
  const data = record(payload).data

  if (!Array.isArray(data)) throw new Error("Confidential model catalog unavailable")

  // Only the gateway may choose an endpoint. Named models never enter the desktop allowlist.
  const available = data.some((value) => {
    const model = record(value)
    const route = record(model.trustedrouter)

    return (
      model.id === "trustedrouter/trusted" &&
      Array.isArray(route.aliases) &&
      route.aliases.includes(CONFIDENTIAL_MODEL) &&
      route.route_kind === "trusted_pool" &&
      route.supports_chat === true &&
      route.internal_only !== true &&
      route.configuration_hidden !== true &&
      route.prepaid_available === true &&
      route.attested_gateway === true &&
      route.required_privacy_tier === 4 &&
      route.privacy_tier === 4 &&
      route.provider_e2ee === true &&
      route.provider_confidential_compute === true &&
      route.provider_zero_data_retention === true &&
      Array.isArray(model.supported_parameters) &&
      model.supported_parameters.includes("tools")
    )
  })

  if (!available) throw new Error("NYTE Trusted is unavailable")

  return new Set([CONFIDENTIAL_MODEL])
}

export function confidentialRequest(value: Schema.Json, models: ReadonlySet<string>, responses = false) {
  const body = record(value)

  if (body.model !== CONFIDENTIAL_MODEL || !models.has(body.model)) throw new Error("Select NYTE Trusted")

  if (body.store === true || body.previous_response_id || body.conversation || body.background === true)
    throw new Error("Stored inference is unavailable")

  if (body.models !== undefined || body.route !== undefined || body.base_url !== undefined)
    throw new Error("Routing overrides are unavailable")
  const { store, ...stateless } = body
  const noFallback = body.allow_fallbacks === false || record(body.provider).allow_fallbacks === false

  if (responses) stateless.store = false

  if (noFallback) stateless.allow_fallbacks = false

  return {
    ...stateless,
    provider: {
      // The confidential hostname checks this literal before authorization.
      // The locked nyte/trusted alias independently enforces tier 4 on every route.
      min_privacy: "confidential",
      data_collection: "deny",
      order: ["tinfoil", "privatemode"],
      only: ["tinfoil", "privatemode"],
    },
  }
}
