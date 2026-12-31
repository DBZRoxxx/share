import type { TrackReferenceOrPlaceholder } from '@livekit/components-react'
import {
  canIsolate,
  canRunTable,
  canSeatPlayers,
  parseIsolated,
  DEFAULT_PLAYER_LABEL,
  MESTRE_LABEL_MAX,
  type TableDetail,
  type TableMember,
} from '@share/shared/table'
import type { Participant } from 'livekit-client'
import { Ear, EarOff, GripVertical, Pencil, WifiOff } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { tableApi } from '@/lib/table-api'
import { useSortable } from '@/lib/use-sortable'
import { cn } from '@/lib/utils'
import { displayName, MediaTile, NameAvatar } from '@/room/media-tile'
import { SeatBar } from '@/sheets/character-card'
import type { SeatBarInfo } from '@/sheets/sheet-list'
import { useIsolatedIds, useIsolation, useMutedByMe } from '@/stores/isolation'
import { useTables } from '@/stores/tables'
import { NotesStack } from './notes'

type SeatBars = Map<string, SeatBarInfo>

/** What is in the spotlight (the middle of the mesa): someone's camera or shared screen. */
export interface Spot {
  identity: string
  source: 'camera' | 'screen'
}

/**
 * The mesa as everyone sees it (and as a stream shows it): the Jogadores'
 * portraits in a column on the left, in seat order, the game in the middle
 * using the whole height, and the Mestre in the top right corner, over the
 * side panel. Seats come from the mesa, not from who is connected, so nobody
 * moves when someone drops or between sessions; a seat whose person is away
 * shows their avatar until they are back. The Mestre (or an Admin) drags the
 * portraits up and down to change the order, for everyone. The Mestre can also
 * mute Jogadores from their portrait: the muted ones only hear one another (and
 * show in black and white), the rest of the mesa only hears those not muted.
 */
export function AroundTable({
  table,
  participants,
  tracks,
  screens,
  bars,
  spot,
  onSpot,
  side,
  footer,
  children,
}: {
  table: TableDetail
  participants: Participant[]
  tracks: Map<string, TrackReferenceOrPlaceholder>
  /** Shared screens by identity, shown under their owner's portrait. */
  screens: Map<string, TrackReferenceOrPlaceholder>
  bars: SeatBars
  spot: Spot | null
  /** Clicking a portrait or a screen puts it in the spotlight (again: takes it out). */
  onSpot: (spot: Spot) => void
  /** Under the Mestre on the right (chat, dice, sheet), as wide as it is. */
  side?: ReactNode
  /** Under the column of Jogadores (full screen: the call's buttons). */
  footer?: ReactNode
  children: ReactNode
}) {
  const online = new Map(participants.map((p) => [p.identity, p]))
  const mestre = table.members.find((m) => m.tag === 'mestre') ?? null
  const seated = seatedJogadores(table.members)
  const mayReorder = canSeatPlayers(table.me) && seated.length > 1
  const { order, dragId, listRef, onPointerDown, onKeyDown, onClickCapture } =
    useSortable<HTMLDivElement>({
      ids: seated.map((m) => m.userId),
      rowAttr: 'data-seat-row',
      enabled: mayReorder,
      onCommit: (ids) => orderSeats(table.channelId, ids),
    })
  const column = order.flatMap((id) => seated.find((m) => m.userId === id) ?? [])
  const known = new Set(table.members.filter((m) => m.tag !== 'espectador').map((m) => m.userId))
  const watching = participants.filter((p) => !known.has(p.identity))
  const isolated = useIsolatedIds()
  const mayIsolate = canIsolate(table.me)
  const chosen = new Set(parseIsolated(useMutedByMe(table.channelId)))

  const seatProps = (member: TableMember): SeatProps => ({
    member,
    participant: online.get(member.userId) ?? null,
    track: tracks.get(member.userId) ?? null,
    screen: online.has(member.userId) ? (screens.get(member.userId) ?? null) : null,
    bar: member.tag === 'mestre' ? null : (bars.get(member.userId) ?? null),
    isolated: isolated.has(member.userId),
    spot: spot?.identity === member.userId ? spot.source : null,
    onSpot: (source) => onSpot({ identity: member.userId, source }),
  })
  const rename = canRunTable(table.me)
    ? (label: string) => renameMestre(table.channelId, label)
    : undefined

  return (
    <div className="bg-wood/40 flex min-w-0 flex-1 gap-2 p-2">
      <aside aria-label="Jogadores" className="flex w-44 shrink-0 flex-col gap-2 xl:w-52">
        <div
          ref={listRef}
          onClickCapture={onClickCapture}
          className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1 pt-1 pb-1"
        >
          {column.map((m) => {
            const label = m.characterName ?? DEFAULT_PLAYER_LABEL
            return (
              <div
                key={m.userId}
                data-seat-row={m.userId}
                onPointerDown={mayReorder ? (e) => onPointerDown(e, m.userId) : undefined}
                className={cn(
                  'group/seat relative transition-transform',
                  mayReorder && 'touch-none',
                  dragId === m.userId && 'z-10 scale-[1.03] opacity-90 drop-shadow-2xl',
                )}
              >
                <Seat props={seatProps(m)}>
                  {(p) => (
                    <Portrait
                      {...p}
                      label={label}
                      variant="player"
                      onIsolate={
                        mayIsolate
                          ? () => useIsolation.getState().toggle(table.channelId, m.userId)
                          : undefined
                      }
                      muting={mayIsolate && chosen.has(m.userId)}
                    />
                  )}
                </Seat>
                {mayReorder && (
                  <button
                    type="button"
                    aria-label={`Mover ${m.nickname} na coluna (setas para cima e para baixo)`}
                    title="Arraste para mudar a ordem"
                    onKeyDown={(e) => onKeyDown(e, m.userId)}
                    className={cn(
                      'absolute top-2 left-2 z-10 rounded-md bg-black/60 p-0.5 text-white opacity-0 backdrop-blur transition-opacity group-hover/seat:opacity-100 focus-visible:opacity-100',
                      dragId === m.userId ? 'cursor-grabbing' : 'cursor-grab',
                    )}
                  >
                    <GripVertical className="size-4" />
                  </button>
                )}
              </div>
            )
          })}
          {(watching.length > 0 || seated.length === 0) && (
            <p className="text-muted text-center text-xs">
              {seated.length === 0 && 'Nenhum jogador na mesa ainda.'}
              {seated.length === 0 && watching.length > 0 && ' · '}
              {watching.length > 0 && `Assistindo: ${watching.map(displayName).join(', ')}`}
            </p>
          )}
        </div>
        {footer}
      </aside>
      <div
        data-dice-area
        className="border-wood bg-felt relative flex min-w-0 flex-1 items-center justify-center rounded-[28px] border-[8px] p-1.5 shadow-[inset_0_0_60px_rgba(0,0,0,0.45)]"
      >
        {children}
      </div>
      <div className={cn('flex shrink-0 flex-col gap-2', !side && 'w-80')}>
        <section
          aria-label="Mestre"
          className="relative mx-auto w-full max-w-80 shrink-0 px-1 pt-1"
        >
          {mestre ? (
            <Seat props={seatProps(mestre)}>
              {(p) => (
                <Portrait {...p} label={table.mestreLabel} variant="mestre" onRename={rename} />
              )}
            </Seat>
          ) : (
            <p className="text-parchment/50 py-6 text-center text-xs italic">
              A mesa está sem Mestre.
            </p>
          )}
          {/* Sussurros hang under the Mestre, over the top of the panel. */}
          <NotesStack table={table} className="inset-x-1 top-full mt-2" />
        </section>
        {side && (
          <div className="flex min-h-0 flex-1 overflow-hidden rounded-2xl [&>aside]:border-l-0">
            {side}
          </div>
        )}
      </div>
    </div>
  )
}

/** Jogadores with their seat; those without one (a full mesa) sit after the last. */
function seatedJogadores(members: TableMember[]): (TableMember & { seat: number })[] {
  const players = members.filter((m) => m.tag === 'jogador')
  const withSeat = players
    .filter((m): m is TableMember & { seat: number } => m.seat !== null)
    .sort((a, b) => a.seat - b.seat)
  let next = withSeat.length ? withSeat[withSeat.length - 1]!.seat + 1 : 0
  const overflow = players
    .filter((m) => m.seat === null)
    .sort((a, b) => a.nickname.localeCompare(b.nickname))
    .map((m) => ({ ...m, seat: next++ }))
  return [...withSeat, ...overflow]
}

/** Saves the Jogadores' new order; on failure the mesa reloads as it is. */
async function orderSeats(channelId: string, ids: string[]) {
  try {
    useTables.getState().set(await tableApi.orderSeats(channelId, ids))
  } catch (e) {
    toast.error(e instanceof Error ? e.message : 'Não deu para mudar a ordem.')
    await useTables.getState().load(channelId)
  }
}

async function renameMestre(channelId: string, mestreLabel: string) {
  try {
    useTables.getState().set(await tableApi.update(channelId, { mestreLabel }))
  } catch (e) {
    toast.error(e instanceof Error ? e.message : 'Não deu para mudar a placa.')
  }
}

type SeatProps = {
  member: TableMember
  participant: Participant | null
  track: TrackReferenceOrPlaceholder | null
  screen: TrackReferenceOrPlaceholder | null
  /** Their character's life; never one for the Mestre. */
  bar: SeatBarInfo | null
  /** Muted by the Mestre: hears only the other muted Jogadores. */
  isolated: boolean
  /** Which of this person's tiles is in the spotlight. */
  spot: Spot['source'] | null
  onSpot: (source: Spot['source']) => void
}

/** A seat: the portrait and, while they share their screen, the screen under it. */
function Seat({ props, children }: { props: SeatProps; children: (p: SeatProps) => ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      {children(props)}
      {props.screen && (
        <ScreenTile
          track={props.screen}
          name={props.member.nickname}
          spotlighted={props.spot === 'screen'}
          onSpot={() => props.onSpot('screen')}
          className="w-full"
        />
      )}
    </div>
  )
}

/** Someone's shared screen, under their portrait; click to put it in the middle. */
function ScreenTile({
  track,
  name,
  spotlighted,
  onSpot,
  className,
}: {
  track: TrackReferenceOrPlaceholder
  name: string
  spotlighted: boolean
  onSpot: () => void
  className?: string
}) {
  return (
    <figure className={cn('flex shrink-0 flex-col items-center', className)}>
      <div
        role="button"
        tabIndex={0}
        title={spotlighted ? 'Tirar do destaque' : 'Destacar no meio da mesa'}
        onClick={onSpot}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSpot()}
        className={cn(
          'w-full cursor-pointer rounded-[14px] bg-[linear-gradient(145deg,#8a8f99,#3b3f47)] p-[3px] shadow-[0_8px_18px_rgba(0,0,0,0.45)]',
          spotlighted && 'ring-accent ring-2 ring-offset-2 ring-offset-transparent',
        )}
      >
        <div className="aspect-video overflow-hidden rounded-[11px] bg-black">
          <MediaTile trackRef={track} variant="strip" clickToSpotlight={false} />
        </div>
      </div>
      <figcaption className="text-parchment/70 mt-1 max-w-full truncate text-[10px] font-semibold tracking-wide uppercase">
        Tela de {name}
      </figcaption>
    </figure>
  )
}

const FRAME = {
  mestre:
    'bg-[linear-gradient(145deg,#f6dc8a,#c8902e_35%,#7a5216_65%,#e8b955)] shadow-[0_0_24px_rgba(224,164,58,0.35),0_10px_24px_rgba(0,0,0,0.5)]',
  player:
    'bg-[linear-gradient(145deg,#c89a66,#7a5230_40%,#4a2f19_70%,#a87a4a)] shadow-[0_8px_18px_rgba(0,0,0,0.45)]',
}
const PLATE = {
  mestre:
    'bg-[linear-gradient(180deg,#f6dc8a,#c8902e)] text-ink border-[#7a5216] text-[11px] xl:text-xs',
  player: 'bg-[linear-gradient(180deg,#e9d3a8,#b78d58)] text-ink border-[#5a3d22] text-[10px]',
}

/**
 * A portrait at the mesa: a carved frame around the camera (or the avatar
 * while the person is away), a name plate under it and their life bar.
 */
function Portrait({
  member,
  participant,
  track,
  bar,
  isolated,
  spot,
  onSpot,
  label,
  variant,
  onRename,
  onIsolate,
  muting = false,
}: SeatProps & {
  label: string
  variant: 'mestre' | 'player'
  /** The Mestre's plate can be renamed by whoever runs the mesa. */
  onRename?: (label: string) => Promise<void>
  /** The Mestre mutes (or unmutes) this Jogador, from the corner. */
  onIsolate?: () => void
  /** The Mestre chose to mute them (`isolated` once the call knows). */
  muting?: boolean
}) {
  const here = !!participant && !!track
  return (
    <figure className="relative flex w-full shrink-0 flex-col items-center">
      <div
        role={here ? 'button' : undefined}
        tabIndex={here ? 0 : undefined}
        title={
          here ? (spot === 'camera' ? 'Tirar do destaque' : 'Destacar no meio da mesa') : undefined
        }
        onClick={here ? () => onSpot('camera') : undefined}
        onKeyDown={
          here ? (e) => (e.key === 'Enter' || e.key === ' ') && onSpot('camera') : undefined
        }
        className={cn(
          'rounded-[20px] p-[5px]',
          'w-full',
          FRAME[variant],
          here && 'cursor-pointer',
          !here && 'saturate-50',
          spot === 'camera' && 'ring-accent ring-2 ring-offset-2 ring-offset-transparent',
        )}
      >
        <div
          className={cn(
            'relative aspect-video overflow-hidden rounded-[15px] bg-black ring-1 ring-black/50 transition-[filter]',
            isolated && 'grayscale',
          )}
        >
          {here ? (
            <MediaTile trackRef={track} variant="strip" clickToSpotlight={false} />
          ) : (
            <div className="bg-surface flex h-full w-full flex-col items-center justify-center gap-1 opacity-70 grayscale">
              <NameAvatar
                seed={member.userId}
                name={member.nickname}
                size="md"
                src={member.avatarUrl}
              />
              <span className="text-muted flex items-center gap-1 text-[10px]">
                <WifiOff className="size-3" /> {member.nickname} · fora da mesa
              </span>
            </div>
          )}
        </div>
      </div>
      {onIsolate && (
        <button
          type="button"
          aria-pressed={muting}
          aria-busy={muting !== isolated}
          aria-label={muting ? `Desmutar ${member.nickname}` : `Mutar ${member.nickname}`}
          title={
            muting
              ? 'Desmutar: volta a ouvir e ser ouvido pela mesa'
              : 'Mutar: só ouve (e é ouvido por) outros jogadores mutados'
          }
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onIsolate()
          }}
          className={cn(
            'absolute top-2 right-2 z-10 rounded-md p-0.5 backdrop-blur transition-colors',
            muting ? 'bg-danger text-white' : 'bg-black/60 text-white hover:bg-black/80',
            muting !== isolated && 'animate-pulse',
          )}
        >
          {muting ? <EarOff className="size-4" /> : <Ear className="size-4" />}
        </button>
      )}
      <Plate label={label} variant={variant} onRename={onRename} />
      {bar && (
        <div className="bg-bg/70 mt-1 w-full rounded-full px-2 py-0.5" title={bar.name}>
          <SeatBar seat={bar} compact />
        </div>
      )}
    </figure>
  )
}

function Plate({
  label,
  variant,
  onRename,
}: {
  label: string
  variant: 'mestre' | 'player'
  onRename?: (label: string) => Promise<void>
}) {
  const [editing, setEditing] = useState<string | null>(null)
  const commit = async () => {
    const next = editing?.trim() ?? ''
    setEditing(null)
    if (next && next !== label && onRename) await onRename(next)
  }
  const plate = cn(
    'font-display relative z-10 -mt-2.5 max-w-[92%] rounded-md border px-3 py-0.5 text-center font-bold tracking-wider uppercase shadow-md shadow-black/40',
    PLATE[variant],
  )
  if (editing !== null) {
    return (
      <input
        autoFocus
        aria-label="Placa do Mestre"
        value={editing}
        maxLength={MESTRE_LABEL_MAX}
        onChange={(e) => setEditing(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') setEditing(null)
        }}
        className={cn(plate, 'w-40 outline-none')}
      />
    )
  }
  return onRename ? (
    <button
      type="button"
      onClick={() => setEditing(label)}
      title="Mudar a placa do Mestre"
      className={cn(plate, 'group flex items-center gap-1')}
    >
      <span className="truncate">{label}</span>
      <Pencil className="size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-70" />
    </button>
  ) : (
    <figcaption className={cn(plate, 'truncate')}>{label}</figcaption>
  )
}
