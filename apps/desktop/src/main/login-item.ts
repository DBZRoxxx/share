import { app } from 'electron'
import { IS_REAL_INSTALL } from './windows-identity'

/** Passed by the Windows startup entry: start in the notification area, no window. */
const HIDDEN_ARG = '--hidden'
/**
 * Value name under HKCU\...\CurrentVersion\Run (the uninstaller removes it by this name).
 * Kept from the app's former name, so existing entries are updated in place.
 */
const RUN_NAME = 'Share'

export const launchedHidden = process.argv.includes(HIDDEN_ARG)

/** Only the real installed app registers itself, never electron.exe or a test build. */
export function canOpenAtLogin(): boolean {
  return process.platform === 'win32' && IS_REAL_INSTALL
}

/**
 * Makes the Windows startup entry match the setting. Runs on every start too,
 * so the default reaches existing installs and the entry follows the exe.
 */
export function applyLoginItem(enabled: boolean): void {
  if (!canOpenAtLogin()) return
  try {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      path: process.execPath,
      args: [HIDDEN_ARG],
      name: RUN_NAME,
    })
  } catch (error) {
    console.warn('[login-item] could not update the startup entry', error)
  }
}
