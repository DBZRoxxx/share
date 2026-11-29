import type { TrackReferenceOrPlaceholder } from '@livekit/components-react'
import {
  canRunTable,
  DEFAULT_PLAYER_LABEL,
  MESTRE_LABEL_MAX,
  seatPlace,
  type TableDetail,
  type TableMember,
} from '@share/shared/table'
import type { Participant } from 'livekit-client'
import { Pencil, WifiOff } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { tableApi } from '@/lib/table-api'
import { cn } from '@/lib/utils'
import { displayName, MediaTile, NameAvatar } from '@/room/media-tile'
import { SeatBar } from '@/screens/characters'
import type { useSeatBars } from '@/sheets/table-characters'
import { useTables } from '@/stores/tables'
import { NotesStack } from './notes'

type SeatBars = ReturnType<typeof useSeatBars>

/** What is in the spotlight (the middle of the mesa): someone's camera or shared screen. */
export interface Spot {
  identity: string
  source: 'camera' | 'screen'
}

/**
 * The mesa as everyone sees it (and as a stream shows it): the Mestre's
 * portrait at the head, each Jogador's portrait at their own seat down the
 * sides, and the game in the middle. Seats come from the mesa, not from who
 * is connected, so nobody moves when someone drops or between sessions; an
 * empty seat shows the person's avatar until they are back.
 */
export function AroundTable({
  table,
  participants,
  tracks,
  screens,
  bars,
  spot,
  onSpot,
  hideSeats,
  children,
}: {
  table: TableDetail
  participants: Participant[]
  tracks: Map<string, TrackReferenceOrPlaceholder>
  /** Shared screens by identity, shown next to their owner's portrait. */
  screens: Map<string, TrackReferenceOrPlaceholder>
  bars: SeatBars
  spot: Spot | null
  /** Clicking a portrait or a screen puts it in the spotlight (again: takes it out). */
  onSpot: (spot: Spot) => void
  /** Only the middle (Foundry over the whole stage). */
  hideSeats: boolean
  children: ReactNode
}) {
  const online = new Map(participants.map((p) => [p.identity, p]))
  const mestre = table.members.find((m) => m.tag === 'mestre') ?? null
  const seated = seatedJogadores(table.members)
  const rows = seated.length ? Math.max(...seated.map((s) => seatPlace(s.seat).row)) + 1 : 0
  const side = (which: 'left' | 'right') =>
    Array.from(
      { length: rows },
      (_, row) =>
        seated.find((s) => {
          const place = seatPlace(s.seat)
          return place.side === which && place.row === row
        }) ?? null,
    )
  const left = side('left')
  const right = side('right')
  const known = new Set(table.members.filter((m) => m.tag !== 'espectador').map((m) => m.userId))
  const watching = participants.filter((p) => !known.has(p.identity))

  if (hideSeats) {
    return (
      <div className="bg-wood/40 relative flex min-w-0 flex-1 flex-col p-1.5">
        <div className="border-wood bg-felt relative min-h-0 flex-1 rounded-2xl border-4 p-1">
          {children}
        </div>
        <NotesStack table={table} />
      </div>
    )
  }

  const seatProps = (member: TableMember): SeatProps => ({
    member,
    participant: online.get(member.userId) ?? null,
    track: tracks.get(member.userId) ?? null,
    screen: online.has(member.userId) ? (screens.get(member.userId) ?? null) : null,
    bar: bars.get(member.userId) ?? null,
    spot: spot?.identity === member.userId ? spot.source : null,
    onSpot: (source) => onSpot({ identity: member.userId, source }),
  })

  return (
    <div className="bg-wood/40 relative flex min-w-0 flex-1 flex-col gap-3 px-3 pt-3 pb-2">
      <section aria-label="Cabeceira" className="flex shrink-0 justify-center">
        {mestre ? (
          <Seat
            props={seatProps(mestre)}
            screenSide="right"
            portrait={(p) => (
              <Portrait
                {...p}
                label={table.mestreLabel}
                variant="mestre"
                onRename={
                  canRunTable(table.me)
                    ? (label) => renameMestre(table.channelId, label)
                    : undefined
                }
              />
            )}
          />
        ) : (
          <p className="text-parchment/50 py-6 text-xs italic">A mesa está sem Mestre.</p>
        )}
      </section>
      {/* A grid keeps both sides in step: seat 1 and seat 2 share a row whoever is there. */}
      <div
        className="grid min-h-0 flex-1 gap-x-3 gap-y-2"
        style={{
          gridTemplateColumns: rows > 0 ? 'auto minmax(0, 1fr) auto' : 'minmax(0, 1fr)',
          gridTemplateRows: `repeat(${Math.max(rows, 1)}, minmax(0, 1fr))`,
        }}
      >
        {rows > 0 &&
          left.map((m, row) => (
            <SeatCell
              key={`l${row}`}
              member={m}
              rows={rows}
              seatProps={seatProps}
              column={1}
              row={row}
            />
          ))}
        <div
          className="border-wood bg-felt relative flex min-w-0 items-center justify-center rounded-[28px] border-[8px] p-1.5 shadow-[inset_0_0_60px_rgba(0,0,0,0.45)]"
          style={{ gridColumn: rows > 0 ? 2 : 1, gridRow: `1 / span ${Math.max(rows, 1)}` }}
        >
          {children}
        </div>
        {rows > 0 &&
          right.map((m, row) => (
            <SeatCell
              key={`r${row}`}
              member={m}
              rows={rows}
              seatProps={seatProps}
              column={3}
              row={row}
            />
          ))}
      </div>
      {(watching.length > 0 || seated.length === 0) && (
        <p className="text-muted shrink-0 truncate text-center text-xs">
          {seated.length === 0 && 'Nenhum jogador na mesa ainda.'}
          {seated.length === 0 && watching.length > 0 && ' · '}
          {watching.length > 0 && `Assistindo: ${watching.map(displayName).join(', ')}`}
        </p>
      )}
      <NotesStack table={table} />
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
  bar: ReturnType<SeatBars['get']> | null
  /** Which of this person's tiles is in the spotlight. */
  spot: Spot['source'] | null
  onSpot: (source: Spot['source']) => void
}

/** A seat: the portrait and, while they share their screen, the screen beside it. */
function Seat({
  props,
  portrait,
  screenSide,
  width,
}: {
  props: SeatProps
  portrait: (p: SeatProps) => ReactNode
  /** Beside the portrait (the head of the mesa) or under it (the sides). */
  screenSide: 'left' | 'right' | 'below'
  width?: string
}) {
  const screen = props.screen && (
    <ScreenTile
      track={props.screen}
      name={props.member.nickname}
      spotlighted={props.spot === 'screen'}
      onSpot={() => props.onSpot('screen')}
      className={width ?? 'w-48 xl:w-56'}
    />
  )
  if (screenSide === 'below') {
    // The screen hangs under the portrait without moving it: seats stay put.
    return (
      <div className={cn('relative flex flex-col items-center', width)}>
        <div className="flex w-full justify-center">{portrait(props)}</div>
        {screen && <div className="absolute inset-x-0 top-full z-10 mt-2">{screen}</div>}
      </div>
    )
  }
  return (
    <div className="flex items-center gap-2">
      {screenSide === 'left' && screen}
      <div className={cn('flex justify-center', width)}>{portrait(props)}</div>
      {screenSide === 'right' && screen}
    </div>
  )
}

/** Someone's shared screen, next to their portrait; click to put it in the middle. */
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
          <MediaTile trackRef={track} variant="strip" doubleClick="fullscreen" />
        </div>
      </div>
      <figcaption className="text-parchment/70 mt-1 max-w-full truncate text-[10px] font-semibold tracking-wide uppercase">
        Tela de {name}
      </figcaption>
    </figure>
  )
}

/** Portrait width: smaller as rows pile up, so every seat fits beside the game. */
const seatWidth = (rows: number) =>
  rows <= 3 ? 'w-36 xl:w-40' : rows === 4 ? 'w-28 xl:w-32' : 'w-24 xl:w-28'

/** One seat in the grid (empty seats keep their cell so nobody shifts). */
function SeatCell({
  member,
  rows,
  seatProps,
  column,
  row,
}: {
  member: TableMember | null
  rows: number
  seatProps: (m: TableMember) => SeatProps
  column: number
  row: number
}) {
  return (
    <section
      aria-label={member ? `Lugar de ${member.nickname}` : 'Lugar vazio'}
      className="flex min-h-0 items-center justify-center"
      style={{ gridColumn: column, gridRow: row + 1 }}
    >
      {member ? (
        <Seat
          props={seatProps(member)}
          // Down the sides, the screen goes under the portrait (saves width).
          screenSide="below"
          width={seatWidth(rows)}
          portrait={(p) => (
            <Portrait
              {...p}
              label={member.characterName ?? DEFAULT_PLAYER_LABEL}
              variant="player"
            />
          )}
        />
      ) : (
        <div className={seatWidth(rows)} />
      )}
    </section>
  )
}

const FRAME = {
  mestre:
    'w-48 xl:w-56 bg-[linear-gradient(145deg,#f6dc8a,#c8902e_35%,#7a5216_65%,#e8b955)] shadow-[0_0_24px_rgba(224,164,58,0.35),0_10px_24px_rgba(0,0,0,0.5)]',
  player:
    'w-full bg-[linear-gradient(145deg,#c89a66,#7a5230_40%,#4a2f19_70%,#a87a4a)] shadow-[0_8px_18px_rgba(0,0,0,0.45)]',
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
  spot,
  onSpot,
  label,
  variant,
  onRename,
}: SeatProps & {
  label: string
  variant: 'mestre' | 'player'
  /** The Mestre's plate can be renamed by whoever runs the mesa. */
  onRename?: (label: string) => Promise<void>
}) {
  const here = !!participant && !!track
  return (
    <figure
      className={cn(
        'relative flex shrink-0 flex-col items-center',
        variant === 'mestre' ? '' : 'w-full',
      )}
    >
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
          FRAME[variant],
          here && 'cursor-pointer',
          !here && 'saturate-50',
          spot === 'camera' && 'ring-accent ring-2 ring-offset-2 ring-offset-transparent',
        )}
      >
        <div className="relative aspect-video overflow-hidden rounded-[15px] bg-black ring-1 ring-black/50">
          {here ? (
            <MediaTile trackRef={track} variant="strip" doubleClick="fullscreen" />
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
