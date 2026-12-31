import { Toaster } from 'sonner'

/** Where the app's messages show: once in the app, and once in a separate window of it. */
export function AppToaster({ offset = 52 }: { offset?: number }) {
  return (
    <Toaster
      theme="dark"
      position="top-center"
      offset={offset}
      toastOptions={{
        classNames: {
          toast: '!bg-surface-2 !border-border !text-fg !rounded-xl',
          description: '!text-muted',
          actionButton: '!bg-accent !text-accent-fg',
        },
      }}
    />
  )
}
