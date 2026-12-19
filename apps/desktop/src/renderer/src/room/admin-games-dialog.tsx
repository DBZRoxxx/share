import { Gamepad2, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/primitives'

/**
 * Explains, before Windows asks, the one-time setup that makes push-to-talk
 * and the sound shortcuts work in games run as administrator. The main
 * process asks for it the first time the window opens (see offerAdminGamesSetup).
 */
export function AdminGamesDialog() {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => window.share.input.onSetupPrompt(() => setOpen(true)), [])

  const later = () => {
    setOpen(false)
    void window.share.settings.set({ adminGames: false })
    toast('Tudo bem', {
      description: 'Dá para ativar depois em Configurações › Voz e áudio.',
    })
  }

  const confirm = async () => {
    setBusy(true)
    try {
      const result = await window.share.input.setup()
      setOpen(false)
      if (result === 'ok') toast.success('Pronto! Os atalhos funcionam também nesses jogos.')
      else if (result === 'declined')
        toast('O Windows não autorizou', {
          description: 'Dá para tentar de novo em Configurações › Voz e áudio.',
        })
      else toast.error('Não deu para configurar. Tente de novo em Configurações › Voz e áudio.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && later()}>
      <DialogContent title="Atalhos em jogos" className="w-[min(440px,calc(100vw-2rem))]">
        <div className="flex flex-col gap-4 px-6 pb-6">
          <div className="flex gap-3">
            <Gamepad2 className="text-accent mt-0.5 size-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col gap-2 text-sm">
              <p>
                Alguns jogos (como os com anti-cheat) rodam como administrador, e o Windows esconde
                o teclado do Tavernly enquanto eles estão abertos.
              </p>
              <p>
                Para o apertar para falar e os atalhos do painel de sons funcionarem neles, o
                Windows vai pedir uma confirmação para o <strong>Tavernly</strong>. É só desta vez.
              </p>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" disabled={busy} onClick={later}>
              Agora não
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => void confirm()}>
              {busy && <Loader2 className="animate-spin" />}
              Continuar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
