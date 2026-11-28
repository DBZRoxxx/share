import { formatRoomId, parseAuthLink, parseRoomInput } from '@share/shared'
import { useEffect } from 'react'
import { toast, Toaster } from 'sonner'
import { Logo } from '@/components/logo'
import { TitleBar } from '@/components/title-bar'
import { TooltipProvider } from '@/components/ui/primitives'
import { CompleteProfileScreen } from '@/screens/complete-profile'
import { HomeScreen } from '@/screens/home'
import { LoginScreen } from '@/screens/login'
import { PreJoinScreen } from '@/screens/prejoin'
import { RoomScreen } from '@/screens/room'
import { SettingsDialog } from '@/room/settings-dialog'
import { useAuth } from '@/stores/auth'
import { useNav } from '@/stores/nav'
import { initUpdates, runScheduledUpdate } from '@/stores/update'

/** A room link that arrived before the user signed in; opened once they are in. */
let queuedRoom: string | null = null

function openRoomLink(roomId: string) {
  if (useAuth.getState().status !== 'ready') {
    queuedRoom = roomId
    return
  }
  const { view, goPrejoin } = useNav.getState()
  if (view.name === 'room') {
    if (view.roomId === roomId) return
    toast(`Convite para a sala ${formatRoomId(roomId)}`, {
      description: 'Sair da sala atual e entrar nela?',
      duration: 15_000,
      action: { label: 'Entrar', onClick: () => goPrejoin(roomId) },
    })
    return
  }
  goPrejoin(roomId)
}

function useDeepLinks() {
  useEffect(() => {
    const open = (url: string) => {
      const auth = parseAuthLink(url)
      if (auth) {
        void useAuth.getState().handleAuthLink(auth)
        return
      }
      const roomId = parseRoomInput(url)
      if (!roomId) {
        toast.error('Link inválido.')
        return
      }
      openRoomLink(roomId)
    }

    // Opens a room link that was waiting for the sign-in.
    const stopAuth = useAuth.subscribe((state, prev) => {
      if (state.status === 'ready' && prev.status !== 'ready' && queuedRoom) {
        const roomId = queuedRoom
        queuedRoom = null
        openRoomLink(roomId)
      }
    })

    void (async () => {
      await useAuth.getState().init()
      // Coming back from an update: straight back into the room.
      const resume = await window.share.app.consumeResume()
      if (resume && useAuth.getState().status === 'ready') {
        useNav.getState().enterRoom(resume.roomId, { resume })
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

/** Updates, tray integration and the "interface started" signal for the main process. */
function useShell() {
  useEffect(() => {
    void window.share.app.rendererReady()
    const stopUpdates = initUpdates()
    const stopTray = window.share.app.onLeaveRoomRequest(() => {
      if (useNav.getState().view.name === 'room') useNav.getState().goHome()
    })
    // Leaving a room runs an update the user postponed until then.
    const stopNav = useNav.subscribe((state, prev) => {
      if (prev.view.name === 'room' && state.view.name !== 'room') runScheduledUpdate()
    })
    return () => {
      stopUpdates()
      stopTray()
      stopNav()
    }
  }, [])
}

export function App() {
  const view = useNav((s) => s.view)
  const auth = useAuth((s) => s.status)
  useDeepLinks()
  useShell()

  return (
    <TooltipProvider delayDuration={400}>
      {auth === 'loading' ? (
        <SplashScreen />
      ) : auth === 'signedOut' ? (
        <LoginScreen />
      ) : auth === 'needsProfile' ? (
        <CompleteProfileScreen />
      ) : view.name === 'room' ? (
        <RoomScreen
          key={view.roomId}
          roomId={view.roomId}
          resume={view.resume}
          create={view.create}
          roomKey={view.roomKey}
        />
      ) : view.name === 'prejoin' ? (
        <PreJoinScreen
          key={view.roomId}
          roomId={view.roomId}
          create={view.create}
          roomKey={view.roomKey}
          error={view.error}
        />
      ) : (
        <HomeScreen />
      )}
      <SettingsDialog />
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
