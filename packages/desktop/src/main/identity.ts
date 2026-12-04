import path from "node:path"

export type Channel = "local" | "dev" | "beta" | "prod"

const appNames: Record<Channel, string> = {
  local: "Trusted CoWork Dev",
  dev: "Trusted CoWork Dev",
  beta: "Trusted CoWork Beta",
  prod: "Trusted Cowork",
}

const appIDs: Record<Channel, string> = {
  local: "com.trustedrouter.cowork.opencodedesktop.dev",
  dev: "com.trustedrouter.cowork.opencodedesktop.dev",
  beta: "com.trustedrouter.cowork.opencodedesktop.beta",
  prod: "com.trustedrouter.cowork.opencodedesktop",
}

// Unpackaged dev runs keep the dev profile directory (`appID`), but use a separate Windows
// AppUserModelID: Electron writes a Start Menu `Electron.lnk` with the active AUMID on the first
// toast, which would otherwise shadow the installed OpenCode Dev shortcut and route its toast
// clicks to bare `electron.exe`.
const LOCAL_APP_USER_MODEL_ID = "com.trustedrouter.cowork.opencodedesktop.local"

export function resolveIdentity(channel: Channel, packaged: boolean) {
  return {
    appName: packaged ? appNames[channel] : appNames.dev,
    appID: packaged ? appIDs[channel] : appIDs.dev,
    appUserModelID: packaged ? appIDs[channel] : LOCAL_APP_USER_MODEL_ID,
  }
}

export function isCollidingDevShortcut(
  shortcut: { readonly appUserModelId?: string; readonly target: string },
  appUserModelID: string,
  execPath: string,
) {
  if (!shortcut.appUserModelId) return false

  if (shortcut.appUserModelId.toLowerCase() !== appUserModelID.toLowerCase()) return false

  return path.win32.normalize(shortcut.target).toLowerCase() !== path.win32.normalize(execPath).toLowerCase()
}
