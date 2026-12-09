import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import {
  AUDIO_PORT_MESSAGE,
  IPC,
  type ElevatedInputStatus,
  type ShareApi,
  type UpdateStatus,
} from '../shared/ipc'

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T) => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

// MessagePorts can't cross the context bridge as arguments, so the port that
// carries app-audio PCM is forwarded to the page with window.postMessage.
ipcRenderer.on(IPC.appAudioPort, (event) => {
  window.postMessage({ type: AUDIO_PORT_MESSAGE }, '*', event.ports)
})

const api: ShareApi = {
  app: {
    info: () => ipcRenderer.invoke(IPC.appInfo),
    openExternal: (url) => ipcRenderer.invoke(IPC.openExternal, url),
    show: () => ipcRenderer.invoke(IPC.showWindow),
    setRoom: (roomId, name) => ipcRenderer.invoke(IPC.setRoom, roomId, name ?? null),
    setBadge: (count, image) => ipcRenderer.invoke(IPC.setBadge, count, image),
    rendererReady: () => ipcRenderer.invoke(IPC.rendererReady),
    consumeResume: () => ipcRenderer.invoke(IPC.consumeResume),
    onLeaveRoomRequest: (callback) => subscribe<void>(IPC.trayLeaveRoom, callback),
  },
  notifications: {
    show: (notification) => ipcRenderer.invoke(IPC.notificationShow, notification),
    onClick: (callback) => subscribe<string>(IPC.notificationClick, callback),
    diagnose: () => ipcRenderer.invoke(IPC.notificationDiagnose),
    openSettings: () => ipcRenderer.invoke(IPC.notificationSettings),
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC.getSettings),
    set: (partial) => ipcRenderer.invoke(IPC.setSettings, partial),
  },
  capture: {
    getSources: () => ipcRenderer.invoke(IPC.getSources),
    select: (sourceId, systemAudio) => ipcRenderer.invoke(IPC.selectSource, sourceId, systemAudio),
    audioSupport: () => ipcRenderer.invoke(IPC.audioSupport),
    startAppAudio: (sourceId) => ipcRenderer.invoke(IPC.startAppAudio, sourceId),
    stopAppAudio: () => ipcRenderer.invoke(IPC.stopAppAudio),
  },
  ptt: {
    configure: (config) => ipcRenderer.invoke(IPC.pttConfigure, config),
    onState: (callback) => subscribe<boolean>(IPC.pttState, callback),
    record: () => ipcRenderer.invoke(IPC.pttRecord),
    cancelRecord: () => ipcRenderer.invoke(IPC.pttCancelRecord),
  },
  input: {
    elevatedStatus: () => ipcRenderer.invoke(IPC.inputElevatedStatus),
    onElevatedStatus: (callback) =>
      subscribe<ElevatedInputStatus>(IPC.inputElevatedStatusChanged, callback),
    setup: () => ipcRenderer.invoke(IPC.inputSetup),
    onSetupPrompt: (callback) => subscribe<void>(IPC.inputSetupPrompt, callback),
  },
  soundHotkeys: {
    configure: (config) => ipcRenderer.invoke(IPC.soundHotkeysConfigure, config),
    onFire: (callback) => subscribe<string>(IPC.soundHotkeyFired, callback),
    record: () => ipcRenderer.invoke(IPC.soundHotkeysRecord),
    cancelRecord: () => ipcRenderer.invoke(IPC.soundHotkeysCancelRecord),
  },
  deepLink: {
    consumePending: () => ipcRenderer.invoke(IPC.consumeDeepLink),
    onOpen: (callback) => subscribe<string>(IPC.deepLinkOpen, callback),
  },
  updater: {
    getStatus: () => ipcRenderer.invoke(IPC.updateGetStatus),
    onStatus: (callback) => subscribe<UpdateStatus>(IPC.updateStatus, callback),
    apply: (resume) => ipcRenderer.invoke(IPC.updateApply, resume),
    check: () => ipcRenderer.invoke(IPC.updateCheck),
  },
}

contextBridge.exposeInMainWorld('share', api)
