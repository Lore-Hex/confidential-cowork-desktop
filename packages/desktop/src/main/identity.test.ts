import { expect, test } from "bun:test"
import { isCollidingDevShortcut, resolveIdentity } from "./identity"

test.each([
  {
    channel: "dev",
    packaged: true,
    appName: "Trusted CoWork Dev",
    appID: "com.trustedrouter.cowork.opencodedesktop.dev",
    appUserModelID: "com.trustedrouter.cowork.opencodedesktop.dev",
  },
  {
    channel: "beta",
    packaged: true,
    appName: "Trusted CoWork Beta",
    appID: "com.trustedrouter.cowork.opencodedesktop.beta",
    appUserModelID: "com.trustedrouter.cowork.opencodedesktop.beta",
  },
  {
    channel: "prod",
    packaged: true,
    appName: "Trusted Cowork",
    appID: "com.trustedrouter.cowork.opencodedesktop",
    appUserModelID: "com.trustedrouter.cowork.opencodedesktop",
  },
  {
    channel: "local",
    packaged: false,
    appName: "Trusted CoWork Dev",
    appID: "com.trustedrouter.cowork.opencodedesktop.dev",
    appUserModelID: "com.trustedrouter.cowork.opencodedesktop.local",
  },
  {
    channel: "dev",
    packaged: false,
    appName: "Trusted CoWork Dev",
    appID: "com.trustedrouter.cowork.opencodedesktop.dev",
    appUserModelID: "com.trustedrouter.cowork.opencodedesktop.local",
  },
] as const)(
  "identity for $channel (packaged=$packaged) isolates unpackaged AUMID from installed channels",
  ({ channel, packaged, appName, appID, appUserModelID }) => {
    expect(resolveIdentity(channel, packaged)).toEqual({ appName, appID, appUserModelID })
  },
)

const installedExe =
  "C:\\Users\\user\\AppData\\Local\\Programs\\com.trustedrouter.cowork.opencodedesktop.dev\\Trusted CoWork Dev.exe"

const devElectron = "D:\\repo\\node_modules\\electron\\dist\\electron.exe"

test.each([
  {
    name: "unpackaged Electron.lnk claiming the installed dev AUMID",
    shortcut: { appUserModelId: "com.trustedrouter.cowork.opencodedesktop.dev", target: devElectron },
    expected: true,
  },
  {
    name: "case-insensitive AUMID match",
    shortcut: { appUserModelId: "COM.TrustedRouter.Cowork.OpenCodeDesktop.Dev", target: devElectron },
    expected: true,
  },
  {
    name: "unpackaged Electron.lnk with the isolated local AUMID",
    shortcut: { appUserModelId: "com.trustedrouter.cowork.opencodedesktop.local", target: devElectron },
    expected: false,
  },
  {
    name: "unrelated app shortcut",
    shortcut: { appUserModelId: "com.example.other", target: devElectron },
    expected: false,
  },
  {
    name: "shortcut without an AUMID",
    shortcut: { target: devElectron },
    expected: false,
  },
  {
    name: "shortcut targeting the installed executable itself",
    shortcut: { appUserModelId: "com.trustedrouter.cowork.opencodedesktop.dev", target: installedExe.toLowerCase() },
    expected: false,
  },
])("isCollidingDevShortcut returns $expected for $name", ({ shortcut, expected }) => {
  expect(isCollidingDevShortcut(shortcut, "com.trustedrouter.cowork.opencodedesktop.dev", installedExe)).toBe(expected)
})
