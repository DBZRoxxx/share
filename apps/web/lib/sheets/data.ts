import {
  cleanValue,
  evaluateSheet,
  isComputed,
  isInventory,
  isStatic,
  itemParts,
  listRows,
  rowsMax,
  type CharacterData,
  type CharacterSummary,
  type FieldValue,
  type ListField,
  type ListRow,
  type SheetLayout,
} from '@share/shared/sheet'

/** Most a character's data may weigh, as JSON. */
export const CHARACTER_DATA_MAX = 100_000

export type PatchResult = { data: CharacterData } | { error: string; status: 400 | 403 | 413 }

/**
 * Applies a data patch to a character: only fields of its sheet, each with a
 * value of the right type, and Mestre-only fields only for the Mestre. Image
 * fields change only through the portrait upload. Keys that left the sheet
 * stay stored as they were. An inventory keeps the lines given while the
 * caller was writing (see `mergeInventory`).
 */
export function applyDataPatch(
  layout: SheetLayout,
  current: CharacterData,
  patch: Record<string, unknown>,
  isMestre: boolean,
  inventory: { channelId?: string; removedRows?: string[] } = {},
): PatchResult {
  const byKey = new Map(layout.fields.map((f) => [f.key, f]))
  const next: CharacterData = { ...current }
  for (const [key, value] of Object.entries(patch)) {
    const field = byKey.get(key)
    if (!field || isStatic(field) || isComputed(field)) {
      return { error: `O campo ${key} não pode ser preenchido.`, status: 400 }
    }
    if (field.editableBy === 'mestre' && !isMestre) {
      return { error: `Só o Mestre muda “${field.label || key}”.`, status: 403 }
    }
    if (field.type === 'image') {
      if (value !== '') return { error: 'Envie a imagem pelo botão do retrato.', status: 400 }
      delete next[key]
      continue
    }
    if (value === null) {
      delete next[key]
      continue
    }
    const clean = cleanValue(field, value)
    if (clean === null) return { error: `Valor inválido em “${field.label || key}”.`, status: 400 }
    if (isInventory(field)) {
      const rows = mergeInventory(field, current[key], clean as ListRow[], inventory.removedRows)
      const known = new Set(listRows(field, current[key]).map((r) => r.image))
      const foreign = rows.some(
        (r) => r.image && !known.has(r.image) && !isItemImage(r.image, inventory.channelId ?? ''),
      )
      if (foreign) return { error: 'Envie a imagem do item pelo botão dela.', status: 400 }
      if (rows.length > rowsMax(field)) return { error: INVENTORY_FULL, status: 400 }
      next[key] = rows
      continue
    }
    next[key] = clean
  }
  if (JSON.stringify(next).length > CHARACTER_DATA_MAX) {
    return { error: 'A ficha ficou grande demais.', status: 413 }
  }
  return { data: next }
}

export const INVENTORY_FULL = 'O inventário está cheio.'

/**
 * The lines of an inventory as the caller sent them, plus the ones they had
 * not seen yet (given by the Mestre meanwhile): those missing that they did
 * not take out. Apps up to 0.48 do not say what was taken out nor know of
 * images and descriptions, which stay as they were.
 */
export function mergeInventory(
  field: ListField,
  stored: FieldValue | undefined,
  sent: ListRow[],
  removed: string[] | undefined,
): ListRow[] {
  const had = listRows(field, stored)
  if (!removed) {
    const byId = new Map(had.map((r) => [r.id, r]))
    return sent.map((r) => ({ ...itemParts(byId.get(r.id) ?? {}), ...r }))
  }
  const gone = new Set([...removed, ...sent.map((r) => r.id)])
  return [...sent, ...had.filter((r) => !gone.has(r.id))]
}

/** A picture uploaded for an item of this mesa (`/api/tables/<cid>/items/image`). */
export const isItemImage = (url: string, channelId: string) => {
  if (!channelId || !URL.canParse(url)) return false
  const { protocol, hostname, pathname } = new URL(url)
  return (
    protocol === 'https:' &&
    hostname.endsWith('.public.blob.vercel-storage.com') &&
    pathname.startsWith(`/items/${channelId}/`)
  )
}

/** The seat bar of a character: the template's `seat` resource, if any. */
export function seatBar(layout: SheetLayout, data: CharacterData): CharacterSummary['seat'] {
  const field = layout.fields.find((f) => f.type === 'resource' && f.seat)
  if (field?.type !== 'resource') return null
  try {
    const n = evaluateSheet(layout, data)
    return {
      label: field.label,
      value: n[field.key] ?? 0,
      max: n[`${field.key}_max`] ?? 0,
      ...(field.color ? { color: field.color } : {}),
    }
  } catch {
    return null
  }
}

/** An image uploaded to a character (its own file in the public Blob store). */
export const isCharacterImage = (value: unknown): value is string =>
  typeof value === 'string' && value.includes('.public.blob.vercel-storage.com/characters/')
