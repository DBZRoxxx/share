import type { PortalSummary } from '@share/shared/portal'
import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/primitives'
import { portalApi } from '@/lib/portal-api'
import { useCall } from '@/stores/call'
import { useNav } from '@/stores/nav'
import { usePortals } from '@/stores/portals'

/** Deleting the Portal: the owner only. */
export function DangerSection({ portal, onDone }: { portal: PortalSummary; onDone: () => void }) {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const remove = async () => {
    setBusy(true)
    try {
      await portalApi.remove(portal.id)
      if (useCall.getState().target?.portalId === portal.id) useCall.getState().leave()
      usePortals.getState().drop(portal.id)
      onDone()
      useNav.getState().goPortals()
      toast(`O Portal “${portal.name}” foi apagado.`, { id: `portal-deleted-${portal.id}` })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu para apagar.')
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        Apagar o Portal tira todos os membros e apaga para sempre os canais, as mensagens e os
        arquivos. Não dá para desfazer.
      </p>
      <Field label={`Digite “${portal.name}” para confirmar`}>
        <Input value={typed} onChange={(e) => setTyped(e.target.value)} />
      </Field>
      <Button
        variant="danger"
        className="self-start"
        disabled={typed.trim() !== portal.name || busy}
        onClick={() => void remove()}
      >
        {busy && <Loader2 className="animate-spin" />} Apagar o Portal
      </Button>
    </div>
  )
}
