import type { ErrorResponse } from '@share/shared'
import {
  canSendNote,
  tableNoteSchema,
  type NotesResponse,
  type TableNote,
} from '@share/shared/table'
import { and, desc, eq, gt, inArray, or, sql } from 'drizzle-orm'
import { tableMembers, tableNotes, users } from '@/db/schema'
import { readBody } from '@/lib/portals/access'
import { publishUser } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, POST', { limit: 120 })
export const OPTIONS = kit.OPTIONS
const KEEP_MS = 24 * 3_600_000

type Params = { params: Promise<{ cid: string }> }

/** Notes the caller sent or received at this mesa in the last day. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  const rows = await ctx.db
    .select({ note: tableNotes, nickname: users.nickname, avatarUrl: users.avatarUrl })
    .from(tableNotes)
    .innerJoin(users, eq(users.id, tableNotes.fromId))
    .where(
      and(
        eq(tableNotes.channelId, ctx.channel.id),
        gt(tableNotes.createdAt, new Date(Date.now() - KEEP_MS)),
        or(
          eq(tableNotes.fromId, ctx.user.id),
          sql`${ctx.user.id}::uuid = any(${tableNotes.toIds})`,
        ),
      ),
    )
    .orderBy(desc(tableNotes.createdAt))
    .limit(50)
  return kit.json<NotesResponse>({
    notes: rows.map((r) => toNote(r.note, { nickname: r.nickname, avatarUrl: r.avatarUrl })),
  })
}

/**
 * Passes a note at the mesa: a Mestre to anyone at it, a Jogador back to the
 * Mestres. Only the people it is for (and who wrote it) ever see it.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, tableNoteSchema, kit.CORS)
  if (body instanceof Response) return body
  const to = [...new Set(body.to)]
  const seats = await ctx.db
    .select({ userId: tableMembers.userId, tag: tableMembers.tag, admin: tableMembers.admin })
    .from(tableMembers)
    .where(and(eq(tableMembers.channelId, ctx.channel.id), inArray(tableMembers.userId, to)))
  if (seats.length !== to.length) {
    return kit.json<ErrorResponse>({ error: 'Alguém do bilhete não está na mesa.' }, 400)
  }
  if (!canSendNote(ctx.seat, seats)) {
    return forbiddenAtTable(
      kit.CORS,
      ctx.seat?.tag === 'jogador'
        ? 'Jogadores mandam bilhetes só para o Mestre.'
        : 'Você não pode mandar bilhetes nesta mesa.',
    )
  }
  const [row] = await ctx.db
    .insert(tableNotes)
    .values({ channelId: ctx.channel.id, fromId: ctx.user.id, toIds: to, text: body.text })
    .returning()
  const note = toNote(row!, { nickname: ctx.user.nickname, avatarUrl: ctx.user.avatarUrl })
  await Promise.all([ctx.user.id, ...to].map((id) => publishUser(id, { type: 'table-note', note })))
  return kit.json<TableNote>(note, 201)
}

function toNote(
  row: typeof tableNotes.$inferSelect,
  from: { nickname: string; avatarUrl: string | null },
): TableNote {
  return {
    id: row.id,
    channelId: row.channelId,
    from: { id: row.fromId, ...from },
    to: row.toIds,
    text: row.text,
    createdAt: row.createdAt.toISOString(),
  }
}
