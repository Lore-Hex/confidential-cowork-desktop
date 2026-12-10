import { expect, test } from "bun:test"
import { confidentialPlugin } from "./confidential"

test("confidential desktop retains local tools but excludes alternate servers and updaters", () => {
  for (const id of ["terminal", "file", "review", "details", "context", "goal"])
    expect(confidentialPlugin({ id })).toBe(true)

  for (const id of ["ssh", "wsl", "pairing", "browser", "updater", "debug", "unknown"])
    expect(confidentialPlugin({ id })).toBe(false)
})
