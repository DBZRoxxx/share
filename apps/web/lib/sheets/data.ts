import {
  cleanValue,
  evaluateSheet,
  isComputed,
  isStatic,
  type CharacterData,
  type CharacterSummary,
  type SheetLayout,
} from '@share/shared/sheet'

/** Most a character's data may weigh, as JSON. */
export const CHARACTER_DATA_MAX = 100_000

export type PatchResult = { data: CharacterData } | { error: string; status: 400 | 403 | 413 }

/**
 * Applies a data patch to a character: only fields of its sheet, each with a
 * value of the right type, and Mestre-only fields only for the Mestre. Image
 * fields change only through the portrait upload. Keys that left the sheet
 * stay stored as they were.
 */
export function applyDataPatch(
  layout: SheetLayout,
  current: CharacterData,
  patch: Record<string, unknown>,
  isMestre: boolean,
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
    next[key] = clean
  }
  if (JSON.stringify(next).length > CHARACTER_DATA_MAX) {
    return { error: 'A ficha ficou grande demais.', status: 413 }
  }
  return { data: next }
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
