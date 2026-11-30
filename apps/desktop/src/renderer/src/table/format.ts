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
