export type RequestFn = (...args: Parameters<typeof fetch>) => Promise<Response>

// Bun exposes a preconnect method on fetch. The SDK gets request-only transport.
export function transport(request: RequestFn): typeof fetch {
  return Object.assign(request, {
    preconnect() {
      throw new Error("Preconnect is disabled")
    },
  })
}
