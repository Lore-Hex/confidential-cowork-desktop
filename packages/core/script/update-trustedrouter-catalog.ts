import path from "node:path"
import { Schema } from "effect"

const Entry = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  context_length: Schema.optional(Schema.NullOr(Schema.Number)),
  top_provider: Schema.Struct({
    context_length: Schema.optional(Schema.NullOr(Schema.Number)),
    max_completion_tokens: Schema.NullOr(Schema.Number),
  }),
  trustedrouter: Schema.Struct({
    supports_chat: Schema.Boolean,
    internal_only: Schema.optional(Schema.Boolean),
    configuration_hidden: Schema.optional(Schema.Boolean),
    synthetic_monitor: Schema.optional(Schema.Boolean),
  }),
})

// Both inputs are downloaded/generated before running this command. No credentials
// or network calls are needed, and metadata never grants routing eligibility.
const [modelsDevPath, publicCatalogPath] = process.argv.slice(2)
if (!modelsDevPath || !publicCatalogPath) throw new Error("Expected models.dev v2 JSON and public TrustedRouter JSON")
const modelsDev = await Bun.file(modelsDevPath).json()
const rows = Schema.decodeUnknownSync(Schema.Struct({ data: Schema.Array(Entry) }))(
  await Bun.file(publicCatalogPath).json(),
).data
if (rows.length < 300 || new Set(rows.map((row) => row.id)).size !== rows.length)
  throw new Error("Refusing incomplete or duplicate catalog")
const provider = modelsDev.trustedrouter
if (!provider || provider.id !== "trustedrouter" || Object.keys(provider.models ?? {}).length < 100)
  throw new Error("Expected validated TrustedRouter models.dev provider")

const snapshotPath = path.join(import.meta.dir, "../src/models-dev/snapshot.txt")
const snapshot = await Bun.file(snapshotPath).json()
snapshot.trustedrouter = provider
await Bun.write(snapshotPath, JSON.stringify(snapshot))

const metadata = Object.fromEntries(rows
  .filter((row) => !row.trustedrouter.internal_only &&
    !row.trustedrouter.configuration_hidden && !row.trustedrouter.synthetic_monitor)
  .sort((a, b) => a.id.localeCompare(b.id))
  .map((row) => {
    const known = provider.models[row.id]
    const context = row.context_length ?? row.top_provider.context_length
    const output = row.top_provider.max_completion_tokens
    return [row.id, {
      name: known?.name ?? row.name,
      context: context && Number.isSafeInteger(context) && context > 0 ? context : undefined,
      output: output && Number.isSafeInteger(output) && output > 0 ? output : undefined,
    }]
  }))
await Bun.write(path.join(import.meta.dir, "../src/config/trustedrouter-catalog.json"), JSON.stringify(metadata, null, 2) + "\n")
console.log(`Updated ${Object.keys(provider.models).length} models.dev entries and ${Object.keys(metadata).length} metadata entries`)
