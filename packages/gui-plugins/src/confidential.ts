const allowed = new Set([
  "context",
  "btw",
  "terminal",
  "file",
  "review",
  "details",
  "microsoft-office",
  "sources",
  "goal",
])

/** Local UI features only; remote servers, pairing, updater and debug are excluded. */
export function confidentialPlugin(entry: { readonly id: string }) {
  return allowed.has(entry.id)
}
