import { BACKGROUND_NOTICE_SHOWN_KEY, KEEP_SERVICE_RUNNING_KEY } from "../storage/keys"
import { getStore } from "../storage/store"

/** The confidential runtime always ends with its owning desktop. */
export function getKeepServiceRunning() {
  return false
}

export function setKeepServiceRunning(_enabled: boolean) {
  getStore().set(KEEP_SERVICE_RUNNING_KEY, false)
}

export function getBackgroundNoticeShown() {
  return getStore().get(BACKGROUND_NOTICE_SHOWN_KEY) === true
}

export function setBackgroundNoticeShown() {
  getStore().set(BACKGROUND_NOTICE_SHOWN_KEY, true)
}
