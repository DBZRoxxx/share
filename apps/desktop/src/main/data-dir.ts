import { join } from 'node:path'
import { app } from 'electron'

/**
 * The app's data folder under %APPDATA% (settings, sign-in, cached chat, logs,
 * update state). It keeps the app's former name: Electron would derive it
 * from productName (now Tavernly), and moving it would sign everyone out and
 * drop their settings.
 */
export const DATA_DIR_NAME = 'Share'

// A side effect on import, so it runs before any other module of the main
// process: index.ts imports this file first.
app.setPath('userData', join(app.getPath('appData'), DATA_DIR_NAME))
