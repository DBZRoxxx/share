import type { Activity } from '@share/shared/social'
import { useEffect } from 'react'
import { socialApi } from '@/lib/social-api'
import { useAuth } from '@/stores/auth'
import { useCall, type CallTarget } from '@/stores/call'

const BEAT_MS = 60_000

function activityOf(target: CallTarget | null, connected: boolean): Activity {
  if (!target || !connected) return null
  if (target.kind === 'dm') return { kind: 'call' }
  if (target.channelKind === 'table') {
    return {
      kind: 'table',
      portalName: target.place.slice(0, 60),
      tableName: target.name.slice(0, 60),
    }
  }
  return {
    kind: 'voice',
    portalName: target.place.slice(0, 60),
    channelName: target.name.slice(0, 60),
  }
}

/**
 * Tells the server the app is open (companheiros and Portal mates see the
 * user online), and what the user is doing: every minute, whenever the call
 * changes, and "offline" when the window closes.
 */
export function usePresenceBeat() {
  const signedIn = useAuth((s) => s.status === 'ready')

  useEffect(() => {
    if (!signedIn) return
    let last = ''
    const send = (force: boolean) => {
      const { target, status } = useCall.getState()
      const activity = activityOf(target, status.state === 'connected')
      const key = JSON.stringify(activity)
      if (!force && key === last) return
      last = key
      void socialApi.heartbeat(activity).catch(() => undefined)
    }
    send(true)
    const timer = setInterval(() => send(true), BEAT_MS)
    const stopCall = useCall.subscribe(() => send(false))
    const bye = () => socialApi.offline()
    window.addEventListener('beforeunload', bye)
    return () => {
      clearInterval(timer)
      stopCall()
      window.removeEventListener('beforeunload', bye)
      bye()
    }
  }, [signedIn])
}
