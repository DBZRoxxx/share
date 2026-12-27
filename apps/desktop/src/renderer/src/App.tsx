import { parseAuthLink, parseRoomInput } from '@share/shared'
import { parseInviteInput } from '@share/shared/portal'
import type { ResumeState } from '@shared/ipc'
import { useEffect } from 'react'
import { toast, Toaster } from 'sonner'
import { CallHost } from '@/call/call-host'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { ScreenErrorBoundary } from '@/components/error-boundary'
import { Logo } from '@/components/logo'
import { TitleBar } from '@/components/title-bar'
import { TooltipProvider } from '@/components/ui/primitives'
import { useTaskbarBadge } from '@/lib/taskbar-badge'
import { usePortalsLive } from '@/portal/live'
import { PortalSwitcher } from '@/portal/portal-switcher'
import { UserCardDialog } from '@/components/user-card'
import { usePresenceBeat } from '@/social/presence'
import { CharacterScreen } from '@/screens/characters'
import { CompleteProfileScreen } from '@/screens/complete-profile'
import { FriendsScreen } from '@/screens/friends'
import { InviteScreen } from '@/screens/invite'
import { LoginScreen } from '@/screens/login'
import { NewPortalScreen } from '@/screens/new-portal'
import { PortalScreen } from '@/screens/portal'
import { HomeScreen } from '@/screens/home'
import { SheetEditorScreen } from '@/sheets/sheet-editor'
import { SheetImportScreen } from '@/sheets/import-pdf'
import { SheetReviewScreen } from '@/sheets/import-review'
import { AdminGamesDialog } from '@/room/admin-games-dialog'
import { SettingsDialog } from '@/room/settings-dialog'
import { useAuth } from '@/stores/auth'
import { useCall } from '@/stores/call'
import { useFriends } from '@/stores/friends'
import { useNav } from '@/stores/nav'
import { usePortals } from '@/stores/portals'
import { initUpdates, runScheduledUpdate } from '@/stores/update'

/** An invite link that arrived before the user signed in; opened once they are in. */
let queuedInvite: string | null = null

function openInviteLink(code: string) {
  if (useAuth.getState().status !== 'ready') {
    queuedInvite = code
    return
  }
  useNav.getState().openInvite(code)
}

function useDeepLinks() {
  useEffect(() => {
    const open = (url: string) => {
      const auth = parseAuthLink(url)
      if (auth) {
        void useAuth.getState().handleAuthLink(auth)
        return
      }
      const code = parseInviteInput(url)
      if (code) {
        openInviteLink(code)
        return
      }
      if (parseRoomInput(url)) {
        toast('As salas antigas não existem mais.', {
          description:
            'Agora tudo acontece nos Portais. Peça um convite de Portal para quem te chamou.',
          duration: 10_000,
        })
        return
      }
      toast.error('Link inválido.')
    }

    // Opens an invite that was waiting for the sign-in.
    const stopAuth = useAuth.subscribe((state, prev) => {
      if (state.status === 'ready' && prev.status !== 'ready' && queuedInvite) {
        const code = queuedInvite
        queuedInvite = null
        openInviteLink(code)
      }
    })

    void (async () => {
      await useAuth.getState().init()
      // Coming back from an update: straight back into the voice channel.
      const resume = await window.share.app.consumeResume()
      if (resume?.channelId && useAuth.getState().status === 'ready') {
        if (resume.portalId) resumeCall(resume)
        else void resumeWhisperCall(resume)
      }
      const url = await window.share.deepLink.consumePending()
      if (url) open(url)
    })()
    const stopLinks = window.share.deepLink.onOpen(open)
    return () => {
      stopAuth()
      stopLinks()
    }
  }, [])
}

/** Rejoins the voice channel the user was in before an update, once the Portais are loaded. */
/** Rejoins the Sussurro call the user was in before an update. */
async function resumeWhisperCall(resume: ResumeState) {
  await useFriends.getState().loadThreads()
  const thread = useFriends.getState().threads.find((t) => t.channelId === resume.channelId)
  if (!thread) return
  useCall.getState().join(
    {
      kind: 'dm',
      portalId: null,
      channelId: thread.channelId,
      roomId: thread.roomId,
      name: thread.other.nickname,
      place: 'Sussurro',
      peerId: thread.other.id,
    },
    { resume },
  )
  useNav.getState().openFriends(thread.other.id)
}

function resumeCall(resume: ResumeState) {
  const tryJoin = () => {
    const portal = usePortals.getState().portals.find((p) => p.id === resume.portalId)
    const channel = portal?.channels.find((c) => c.id === resume.channelId)
    if (!portal || !channel?.roomId) return false
    useCall.getState().join(
      {
        portalId: portal.id,
        channelId: channel.id,
        roomId: channel.roomId,
        name: channel.name,
        kind: 'portal',
        place: portal.name,
      },
      { resume },
    )
    useNav.getState().openPortal(portal.id, channel.id)
    return true
  }
  if (usePortals.getState().status === 'ready' && tryJoin()) return
  const stop = usePortals.subscribe((s) => {
    if (s.status !== 'ready') return
    stop()
    if (!tryJoin()) toast('O canal de voz em que você estava não existe mais.')
  })
}

/** Updates, tray integration and the "interface started" signal for the main process. */
function useShell() {
  useEffect(() => {
    void window.share.app.rendererReady()
    const stopUpdates = initUpdates()
    const stopTray = window.share.app.onLeaveRoomRequest(() => useCall.getState().leave())
    // Leaving the voice channel runs an update the user postponed until then.
    const stopCall = useCall.subscribe((state, prev) => {
      if (prev.target && !state.target) runScheduledUpdate()
    })
    // Signing out ends the call and goes back to the start.
    const stopAuth = useAuth.subscribe((state, prev) => {
      if (prev.status === 'ready' && state.status !== 'ready') {
        useCall.getState().leave()
        useNav.getState().goPortals()
      }
    })
    return () => {
      stopUpdates()
      stopTray()
      stopCall()
      stopAuth()
    }
  }, [])
}

export function App() {
  const view = useNav((s) => s.view)
  const auth = useAuth((s) => s.status)
  useDeepLinks()
  useShell()
  usePortalsLive()
  useTaskbarBadge()
  usePresenceBeat()

  return (
    <TooltipProvider delayDuration={400}>
      <CallHost>
        <ScreenErrorBoundary
          resetKey={JSON.stringify(view) + auth}
          onReset={() => useNav.getState().goPortals()}
        >
          {auth === 'loading' ? (
            <SplashScreen />
          ) : auth === 'signedOut' ? (
            <LoginScreen />
          ) : auth === 'needsProfile' ? (
            <CompleteProfileScreen />
          ) : view.name === 'portal' ? (
            <PortalScreen portalId={view.portalId} channelId={view.channelId} />
          ) : view.name === 'newPortal' ? (
            <NewPortalScreen />
          ) : view.name === 'friends' ? (
            <FriendsScreen userId={view.userId} requests={!!view.requests} />
          ) : view.name === 'character' ? (
            <CharacterScreen key={view.id} id={view.id} />
          ) : view.name === 'sheetEditor' ? (
            <SheetEditorScreen
              key={view.templateId}
              templateId={view.templateId}
              channelId={view.channelId}
            />
          ) : view.name === 'sheetImport' ? (
            <SheetImportScreen key={view.channelId} channelId={view.channelId} />
          ) : view.name === 'sheetReview' ? (
            <SheetReviewScreen
              key={view.templateId}
              templateId={view.templateId}
              channelId={view.channelId}
            />
          ) : view.name === 'invite' ? (
            <InviteScreen key={view.code} code={view.code} />
          ) : (
            <HomeScreen />
          )}
        </ScreenErrorBoundary>
        <PortalSwitcher />
        <UserCardDialog />
      </CallHost>
      <SettingsDialog />
      <AdminGamesDialog />
      <ConfirmDialog />
      <Toaster
        theme="dark"
        position="top-center"
        offset={52}
        toastOptions={{
          classNames: {
            toast: '!bg-surface-2 !border-border !text-fg !rounded-xl',
            description: '!text-muted',
            actionButton: '!bg-accent !text-accent-fg',
          },
        }}
      />
    </TooltipProvider>
  )
}

function SplashScreen() {
  return (
    <div className="flex h-full flex-col">
      <TitleBar />
      <main className="flex flex-1 items-center justify-center">
        <Logo className="size-14 animate-pulse" />
      </main>
    </div>
  )
}
