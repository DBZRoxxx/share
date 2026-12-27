import { create } from 'zustand'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/primitives'

interface ConfirmRequest {
  title: string
  description: string
  /** What the confirming button says, e.g. "Banir". */
  action: string
}

const useConfirm = create<{
  open: boolean
  request: ConfirmRequest | null
  resolve: ((ok: boolean) => void) | null
}>()(() => ({ open: false, request: null, resolve: null }))

/** Asks before something that affects others; false when the user backs out. */
export function confirmAction(request: ConfirmRequest): Promise<boolean> {
  useConfirm.getState().resolve?.(false)
  return new Promise((resolve) => useConfirm.setState({ open: true, request, resolve }))
}

function answer(ok: boolean) {
  const { resolve } = useConfirm.getState()
  useConfirm.setState({ open: false, resolve: null })
  resolve?.(ok)
}

/** Shows what {@link confirmAction} asks. Mounted once, by the app. */
export function ConfirmDialog() {
  const { open, request } = useConfirm()
  return (
    <Dialog open={open} onOpenChange={(o) => !o && answer(false)}>
      {request && (
        <DialogContent
          title={request.title}
          description={request.description}
          role="alertdialog"
          className="w-[min(440px,calc(100vw-2rem))]"
        >
          <div className="flex justify-end gap-2 px-6 pb-6">
            <Button variant="ghost" autoFocus onClick={() => answer(false)}>
              Cancelar
            </Button>
            <Button variant="danger" onClick={() => answer(true)}>
              {request.action}
            </Button>
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}
