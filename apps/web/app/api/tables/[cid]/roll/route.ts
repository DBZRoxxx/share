import { randomInt } from 'node:crypto'
import type { ErrorResponse } from '@share/shared'
import { DiceError, rollDice, type DiceRoll } from '@share/shared/dice'
import { has, P } from '@share/shared/permissions'
import { canRoll, canRollSecret, rollRequestSchema, type RollResponse } from '@share/shared/table'
import { metaKey } from '@/lib/chat-plan'
import { readBody } from '@/lib/portals/access'
import { appendChannelEvents } from '@/lib/portals/channel-db'
import { deliverMessages } from '@/lib/portals/deliver'
import { publishUser } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'
import { mestreIds } from '@/lib/tables/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 120 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/**
 * Rolls dice at the mesa. The server rolls (nobody can fake a result) and
 * writes the roll into the mesa's chat. A Mestre's hidden roll only tells the
 * table that it happened; the result goes to the Mestres.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!canRoll(ctx.seat)) return forbiddenAtTable(kit.CORS, 'Espectadores só assistem.')
  if (!has(ctx.perms, P.SEND_MESSAGES)) {
    return forbiddenAtTable(kit.CORS, 'Você não pode enviar mensagens nesta mesa.')
  }
  const body = await readBody(request, rollRequestSchema, kit.CORS)
  if (body instanceof Response) return body
  if (body.secret && !canRollSecret(ctx.seat)) {
    return forbiddenAtTable(kit.CORS, 'Só o Mestre rola escondido.')
  }
  let roll: DiceRoll
  try {
    roll = rollDice(body.expr, (sides) => randomInt(1, sides + 1))
  } catch (error) {
    // What only shows while rolling: `(2d100)d6` came to too many dice.
    if (!(error instanceof DiceError)) throw error
    return kit.json<ErrorResponse>({ error: `${error.message}.` }, 400)
  }
  const { expr, ...result } = roll

  const id = `roll-${crypto.randomUUID()}`
  const event = {
    v: 1 as const,
    id,
    ts: Date.now(),
    kind: 'roll' as const,
    expr,
    ...(body.label ? { label: body.label } : {}),
    result: body.secret ? null : result,
  }
  const stored = await appendChannelEvents(ctx.db, ctx.channel.id, ctx.user.id, [
    {
      id,
      member: JSON.stringify({ from: ctx.user.id, fromName: ctx.user.nickname, event }),
      meta: [
        [metaKey.author(id), ctx.user.id],
        [metaKey.roll(id), '1'],
      ],
    },
  ])
  void deliverMessages(ctx, stored)

  if (body.secret) {
    const others = (await mestreIds(ctx.db, ctx.channel.id)).filter((u) => u !== ctx.user.id)
    await Promise.all(
      others.map((userId) =>
        publishUser(userId, {
          type: 'secret-roll',
          channelId: ctx.channel.id,
          from: { id: ctx.user.id, nickname: ctx.user.nickname },
          expr,
          label: body.label,
          result,
        }),
      ),
    )
  }
  return kit.json<RollResponse>({ expr, label: body.label, result, secret: body.secret })
}
