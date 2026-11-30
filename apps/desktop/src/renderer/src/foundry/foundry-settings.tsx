import { FORGE_PLANS_URL, parseFoundryUrl } from '@share/shared/foundry'
import type { TableDetail } from '@share/shared/table'
import { AlertTriangle, Check, ExternalLink, Loader2, Unplug } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/primitives'
import { tableApi } from '@/lib/table-api'
import { useTables } from '@/stores/tables'

/**
 * Foundry VTT (in Configurar a mesa): the Mestre pastes the server address
 * once; everyone at the mesa gets it and opens Foundry in the middle of the
 * mesa when they sit down. How the server is reached (Radmin, Hamachi, a
 * tunnel, The Forge) is up to the Mestre.
 */
export function FoundrySettings({ table }: { table: TableDetail }) {
  const [input, setInput] = useState(table.foundry?.url ?? '')
  const [busy, setBusy] = useState(false)
  const parsed = input.trim() ? parseFoundryUrl(input) : null
  const error = parsed && 'error' in parsed ? parsed.error : null
  const address = parsed && !('error' in parsed) ? parsed : null
  const changed = (address?.url ?? '') !== (table.foundry?.url ?? '')

  const save = async (foundryUrl: string | null) => {
    setBusy(true)
    try {
      const detail = await tableApi.update(table.channelId, { foundryUrl })
      useTables.getState().set(detail)
      setInput(detail.foundry?.url ?? '')
      toast(
        foundryUrl
          ? 'Foundry salvo. Todos da mesa já recebem o endereço: ele abre no meio da mesa quando sentarem.'
          : 'A mesa deixou de usar o Foundry.',
      )
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não deu para salvar.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="text-muted text-xs">
        Cole o endereço do servidor do Foundry VTT onde vocês jogam. Não precisa mandar para
        ninguém: todos da mesa recebem e o Foundry abre no meio da mesa, cada um com o próprio
        usuário do Foundry. A voz e o vídeo continuam no Share, então deixe o áudio e vídeo do
        Foundry desligado no mundo.
      </p>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (address && changed) void save(address.url)
        }}
      >
        <Field
          label="Endereço do Foundry"
          hint={
            error ? (
              <span className="text-danger">{error}</span>
            ) : address ? (
              <span>
                {address.host === 'forge' ? 'The Forge' : 'Servidor'} · {address.label}
                {address.url !== input.trim() && ` · vai abrir ${address.url}`}
              </span>
            ) : (
              'Exemplos: http://26.14.2.9:30000 (Radmin), http://25.1.2.3:30000 (Hamachi), https://minha-mesa.trycloudflare.com'
            )
          }
        >
          <Input
            value={input}
            spellCheck={false}
            placeholder="http://26.14.2.9:30000"
            aria-invalid={!!error}
            className={error ? 'border-danger font-mono text-xs' : 'font-mono text-xs'}
            onChange={(e) => setInput(e.target.value)}
          />
        </Field>
        {address?.warning && (
          <p className="bg-warning/10 text-fg flex gap-2 rounded-lg p-2.5 text-xs">
            <AlertTriangle className="text-warning size-4 shrink-0" />
            {address.warning}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary" disabled={busy || !address || !changed}>
            {busy ? <Loader2 className="animate-spin" /> : <Check />} Salvar
          </Button>
          {address && (
            <Button type="button" onClick={() => void window.share.app.openExternal(address.url)}>
              <ExternalLink /> Testar no navegador
            </Button>
          )}
          {table.foundry && (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => void save(null)}>
              <Unplug /> Não usar Foundry
            </Button>
          )}
        </div>
      </form>

      <section className="border-border flex flex-col gap-2 rounded-xl border p-4">
        <h3 className="text-sm font-semibold">Servidor na própria máquina</h3>
        <p className="text-muted text-xs">
          Inicie o Foundry e o mundo antes da sessão. Os jogadores precisam alcançar o seu
          computador: pela mesma VPN (Radmin, Hamachi), por um túnel (como o do Cloudflare) ou
          abrindo a porta 30000 no roteador. Cada jogador entra com o usuário que você criou para
          ele no Foundry; o Share lembra o login.
        </p>
      </section>

      <section className="border-border flex flex-col gap-2 rounded-xl border p-4">
        <h3 className="text-sm font-semibold">The Forge</h3>
        <p className="text-muted text-xs">
          Se o seu mundo está na The Forge, cole o{' '}
          <strong className="text-fg">link de convite do jogo</strong> (Game Invitation Link, em My
          Foundry), não só o endereço do jogo: assim os jogadores entram direto. Cada jogador
          precisa de uma conta na The Forge; ele entra nela uma vez dentro do Share e fica salvo.
          Entrar com e-mail ou Discord funciona melhor: o Google pode bloquear o login dentro de
          apps.
        </p>
        <p className="text-muted text-xs">
          Não tem servidor? A The Forge hospeda o Foundry por assinatura (você ainda precisa da sua
          licença do Foundry).
        </p>
        <Button
          type="button"
          size="sm"
          className="self-start"
          onClick={() => void window.share.app.openExternal(FORGE_PLANS_URL)}
        >
          <ExternalLink /> Ver planos da The Forge
        </Button>
      </section>
    </div>
  )
}
