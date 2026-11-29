const dayFormat = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
})
const timeFormat = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })

/** "sex, 28 nov · 20h", "hoje · 20h30", "amanhã · 19h". */
export function sessionWhen(iso: string, now = new Date()): string {
  const at = new Date(iso)
  const day = new Date(at)
  day.setHours(0, 0, 0, 0)
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const diff = Math.round((day.getTime() - today.getTime()) / 86_400_000)
  const label =
    diff === 0
      ? 'hoje'
      : diff === 1
        ? 'amanhã'
        : dayFormat.format(at).replace(/\./g, '').replace(' de ', ' ')
  const time = timeFormat.format(at).replace(':00', 'h').replace(':', 'h')
  return `${label} · ${time}`
}

/** "1h23" or "12 min" since a moment. */
export function elapsed(iso: string, now = Date.now()): string {
  const min = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000))
  if (min < 60) return `${min} min`
  return `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`
}

/** "1 sessão jogada", "14 sessões jogadas". */
export function sessionsPlayed(n: number): string {
  return n === 1 ? '1 sessão jogada' : `${n} sessões jogadas`
}
