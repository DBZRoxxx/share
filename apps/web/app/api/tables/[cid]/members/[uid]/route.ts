import type { ErrorResponse } from '@share/shared'
import {
  canAdminTable,
  canPublish,
  tableMemberUpdateSchema,
  type TableDetail,
} from '@share/shared/table'
import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { tableMembers } from '@/db/schema'
import { reseatParticipant } from '@/lib/livekit'
import { readBody } from '@/lib/portals/access'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'
import { firstFreeSeat, takenSeats } from '@/lib/tables/seats'
import { mestreIds, seatOf, tableDetail } from '@/lib/tables/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('PATCH, DELETE', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string; uid: string }> }

async function target(request: Request, params: Params['params']) {
  const { cid, uid } = await params
  const ctx = await requireTable(request, cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!canAdminTable(ctx.seat)) {
    return forbiddenAtTable(kit.CORS, 'Só os admins da mesa mudam tags e Admin.')
  }
  const missing = () =>
    kit.json<ErrorResponse>({ error: 'Essa pessoa não está na mesa.', code: 'not_found' }, 404)
  if (!z.string().uuid().safeParse(uid).success) return missing()
  const seat = await seatOf(ctx.db, ctx.channel.id, uid)
  if (!seat) return missing()
  return { ...ctx, target: seat }
}

/**
 * Sets someone's tag (Mestre, Jogador, Espectador), Admin or place at this
 * mesa. If they are in the call, what they may publish changes right away.
 * Jogadores keep a fixed seat: becoming one takes the first free seat, a new
 * Mestre's seat goes to the Mestre stepping down, and moving to a taken seat
 * swaps the two.
 */
export async function PATCH(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await target(request, params)
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, tableMemberUpdateSchema, kit.CORS)
  if (body instanceof Response) return body
  // A mesa always keeps an Admin.
  if (body.admin === false && ctx.target.userId === ctx.user.id) {
    const admins = (await tableDetail(ctx.db, ctx.channel, ctx.table, ctx.user.id)).members.filter(
      (m) => m.admin,
    )
    if (admins.length <= 1) {
      return kit.json<ErrorResponse>({ error: 'A mesa precisa de pelo menos um Admin.' }, 409)
    }
  }
  // A mesa has one Mestre at a time: the Mestre steps down only by choosing another.
  if (ctx.target.tag === 'mestre' && body.tag && body.tag !== 'mestre') {
    return kit.json<ErrorResponse>(
      { error: 'Escolha outra pessoa como Mestre; quem é Mestre hoje passa a Jogador.' },
      409,
    )
  }
  const handOver = body.tag === 'mestre' && ctx.target.tag !== 'mestre'
  const previous = handOver
    ? (await mestreIds(ctx.db, ctx.channel.id)).filter((id) => id !== ctx.target.userId)
    : []
  const newTag = body.tag ?? ctx.target.tag
  if (body.seat !== undefined && newTag !== 'jogador') {
    return kit.json<ErrorResponse>({ error: 'Só Jogadores têm lugar à mesa.' }, 400)
  }

  const taken = await takenSeats(ctx.db, ctx.channel.id)
  const mySeat = [...taken].find(([, id]) => id === ctx.target.userId)?.[0] ?? null
  const at = (userId: string) =>
    and(eq(tableMembers.channelId, ctx.channel.id), eq(tableMembers.userId, userId))
  const steps = []
  let seat: number | null | undefined
  if (newTag !== 'jogador') {
    seat = null
  } else if (body.seat !== undefined && body.seat !== mySeat) {
    const holder = taken.get(body.seat)
    if (holder) {
      // Swap: free the seat first (seats are unique), then trade places.
      steps.push(ctx.db.update(tableMembers).set({ seat: null }).where(at(holder)))
      steps.push(ctx.db.update(tableMembers).set({ seat: null }).where(at(ctx.target.userId)))
      seat = body.seat
    } else {
      seat = body.seat
    }
  } else if (mySeat === null) {
    seat = firstFreeSeat(taken)
  }
  if (previous.length) {
    // One Mestre at a time and one person per seat: free the new Mestre's
    // seat, seat the Mestre stepping down there (or at the first free seat),
    // and only then crown the new Mestre (below).
    const free = new Map(taken)
    if (mySeat !== null) free.delete(mySeat)
    const handed = mySeat ?? firstFreeSeat(free)
    if (mySeat !== null) {
      steps.push(ctx.db.update(tableMembers).set({ seat: null }).where(at(ctx.target.userId)))
    }
    steps.push(
      ctx.db
        .update(tableMembers)
        .set({ tag: 'jogador', seat: handed })
        .where(
          and(eq(tableMembers.channelId, ctx.channel.id), inArray(tableMembers.userId, previous)),
        ),
    )
  }
  const { seat: _asked, ...rest } = body
  steps.push(
    ctx.db
      .update(tableMembers)
      .set({ ...rest, ...(seat !== undefined && { seat }) })
      .where(at(ctx.target.userId)),
  )
  if (body.seat !== undefined && taken.get(body.seat) && body.seat !== mySeat) {
    steps.push(
      ctx.db
        .update(tableMembers)
        .set({ seat: mySeat })
        .where(at(taken.get(body.seat)!)),
    )
  }
  const [first, ...more] = steps
  await ctx.db.batch([first!, ...more])
  if (ctx.channel.roomId) {
    const roomId = ctx.channel.roomId
    if (body.tag) {
      void reseatParticipant(roomId, ctx.target.userId, {
        tag: body.tag,
        canPublish: canPublish({ ...ctx.target, tag: body.tag }),
      })
    }
    for (const id of previous) {
      void reseatParticipant(roomId, id, { tag: 'jogador', canPublish: true })
    }
  }
  void publishPortal(ctx.portal.id, { type: 'table', channelId: ctx.channel.id })
  return kit.json<TableDetail>(await tableDetail(ctx.db, ctx.channel, ctx.table, ctx.user.id))
}

/** Takes someone off the mesa (they may come back as Espectador). */
export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await target(request, params)
  if (ctx instanceof Response) return ctx
  if (ctx.target.userId === ctx.user.id) {
    return kit.json<ErrorResponse>({ error: 'Para sair, use Sair da mesa.' }, 400)
  }
  await ctx.db
    .delete(tableMembers)
    .where(
      and(eq(tableMembers.channelId, ctx.channel.id), eq(tableMembers.userId, ctx.target.userId)),
    )
  if (ctx.channel.roomId) {
    void reseatParticipant(ctx.channel.roomId, ctx.target.userId, {
      tag: 'espectador',
      canPublish: false,
    })
  }
  void publishPortal(ctx.portal.id, { type: 'table', channelId: ctx.channel.id })
  return new Response(null, { status: 204, headers: kit.CORS })
}
