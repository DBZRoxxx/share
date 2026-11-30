import type { TableSheet } from '@share/shared/sheet'
import { BUILTIN_SHEETS, BUILTIN_SYSTEM_IDS } from '@share/shared/sheets'
import type { TableDetail } from '@share/shared/table'
import { EyeOff, FilePlus2, FileText, Loader2, ListChecks, PencilRuler, Send } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/primitives'
import { sheetApi } from '@/lib/sheet-api'
import { cn } from '@/lib/utils'
import { usePortalUi } from '@/portal/portal-ui'
import { useNav } from '@/stores/nav'
import { useSheets, useTableCharacters, useTableSheets } from '@/stores/sheets'

const STATE: Record<TableSheet['state'], { label: string; className: string }> = {
  draft: { label: 'Rascunho', className: 'bg-surface-2 text-muted' },
  published: { label: 'Publicada', className: 'bg-success/15 text-success' },
  unpublished: { label: 'Despublicada', className: 'bg-warning/15 text-warning' },
}

/**
 * Fichas da mesa (B16): each sheet attached, its state and version, and the
 * Mestre's actions: edit, publish, take back, add a ready-made or blank one.
 */
export function TableSheets({ table }: { table: TableDetail }) {
  const sheets = useTableSheets(table.channelId)
  const characters = useTableCharacters(table.channelId)
  const [busy, setBusy] = useState<string | null>(null)
  const run = async (key: string, fn: () => Promise<{ sheets: TableSheet[] }>, done?: string) => {
    setBusy(key)
    try {
      const { sheets: next } = await fn()
      useSheets.getState().setTableSheets(table.channelId, next)
      if (done) toast(done)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não deu certo.')
    } finally {
      setBusy(null)
    }
  }
  const edit = (templateId: string) => {
    usePortalUi.getState().set({ tableSettings: null })
    useNav.getState().openSheetEditor(templateId, table.channelId)
  }
  const reviewImport = (templateId: string) => {
    usePortalUi.getState().set({ tableSettings: null })
    useNav.getState().openSheetReview(templateId, table.channelId)
  }
  const importPdf = () => {
    usePortalUi.getState().set({ tableSettings: null })
    useNav.getState().openSheetImport(table.channelId)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <p className="text-muted flex-1 text-xs">
          Cada ficha publicada aparece para os jogadores desta mesa em “Novo personagem”. Fichas
          ficam guardadas no Portal. Editar cria uma nova versão, que só chega aos jogadores quando
          você publica de novo; personagens já criados mantêm os dados.
        </p>
        <Menu>
          <MenuTrigger asChild>
            <Button size="sm" disabled={!!busy}>
              <FilePlus2 /> Adicionar ficha
            </Button>
          </MenuTrigger>
          <MenuContent align="end">
            {BUILTIN_SYSTEM_IDS.map((id) => (
              <MenuItem
                key={id}
                onSelect={() =>
                  void run(
                    'add',
                    () => sheetApi.addSheet(table.channelId, id),
                    `${BUILTIN_SHEETS[id].name} adicionada como rascunho.`,
                  )
                }
              >
                {BUILTIN_SHEETS[id].name}
              </MenuItem>
            ))}
            <MenuSeparator />
            <MenuItem
              onSelect={() =>
                void run(
                  'add',
                  () => sheetApi.addSheet(table.channelId, 'custom'),
                  'Folha em branco adicionada. Abra para montar.',
                )
              }
            >
              Criar do zero (folha em branco)
            </MenuItem>
            <MenuItem onSelect={importPdf}>
              <FileText className="size-4" /> Importar de PDF
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
      {sheets.length === 0 ? (
        <p className="border-border text-muted rounded-xl border border-dashed p-4 text-sm">
          Nenhuma ficha nesta mesa ainda.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {sheets.map((s) => {
            const t = s.template
            const used = characters.filter((c) => c.templateId === t.id).length
            const behind = s.state === 'published' && s.publishedVersion !== t.version
            const toReview = t.pdf
              ? t.layout.fields.filter((f) => t.pdf!.review[f.id]?.status === 'review').length
              : 0
            return (
              <li key={t.id} className="border-border flex flex-col gap-2 rounded-xl border p-3">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-semibold">{t.name}</span>
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase',
                      STATE[s.state].className,
                    )}
                  >
                    {STATE[s.state].label}
                  </span>
                </div>
                <p className="text-muted text-xs">
                  {t.origin === 'pdf'
                    ? `Importada de PDF${t.pdf?.system ? ` (${t.pdf.system})` : ''}`
                    : t.system in BUILTIN_SHEETS
                      ? 'Folha pronta'
                      : 'Ficha própria'}{' '}
                  · versão {t.version}
                  {s.publishedVersion ? ` · jogadores têm a v${s.publishedVersion}` : ''} ·{' '}
                  {used === 1 ? '1 personagem' : `${used} personagens`} · {t.layout.pages}{' '}
                  {t.layout.pages === 1 ? 'página' : 'páginas'}
                </p>
                {behind && (
                  <p className="text-warning text-xs">
                    Há mudanças salvas que os jogadores ainda não receberam.
                  </p>
                )}
                {toReview > 0 && (
                  <p className="text-xs text-[#f0a35e]">
                    {toReview === 1 ? '1 campo para revisar' : `${toReview} campos para revisar`}{' '}
                    antes de publicar.
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {t.origin === 'pdf' && (
                    <Button
                      size="sm"
                      variant={toReview > 0 ? 'primary' : 'secondary'}
                      onClick={() => reviewImport(t.id)}
                    >
                      <ListChecks /> Revisar
                    </Button>
                  )}
                  <Button size="sm" onClick={() => edit(t.id)}>
                    <PencilRuler /> Editar ficha
                  </Button>
                  {(s.state !== 'published' || behind) && (
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={!!busy}
                      onClick={() =>
                        void run(
                          t.id,
                          () => sheetApi.setSheetState(table.channelId, t.id, 'published'),
                          `${t.name} publicada. Os jogadores da mesa foram avisados.`,
                        )
                      }
                    >
                      {busy === t.id ? <Loader2 className="animate-spin" /> : <Send />}
                      {behind ? `Publicar v${t.version}` : 'Publicar'}
                    </Button>
                  )}
                  {s.state === 'published' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={!!busy}
                      onClick={() =>
                        void run(
                          t.id,
                          () => sheetApi.setSheetState(table.channelId, t.id, 'unpublished'),
                          `${t.name} despublicada. Os personagens que existem continuam funcionando.`,
                        )
                      }
                    >
                      <EyeOff /> Despublicar
                    </Button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
