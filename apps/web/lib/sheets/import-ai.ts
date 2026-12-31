import { ApiError, FinishReason, GoogleGenAI, ThinkingLevel, type Part } from '@google/genai'
import {
  importResultSchema,
  widgetsToNeighbors,
  type ImportMode,
  type ImportResult,
  type PdfLabel,
  type PdfWidget,
} from '@share/shared/sheet-import'
import { z } from 'zod'

/**
 * Asks Gemini what each field of a character sheet PDF is (Fase 7). It sees
 * the pages as images, the PDF's form fields with the printed words around
 * each one, and answers in a fixed JSON shape (`importResultSchema`) that
 * `buildImportedLayout` turns into a template.
 *
 * GEMINI_API_KEY turns it on; GEMINI_IMPORT_MODEL picks the first model to try.
 */

/**
 * Tried in order: when one is overloaded or slow (common on the free tier),
 * the next one reads. 3.5 Flash read a 35-field sheet in about 18 s, Flash-Lite
 * in 9 s with a few fields fewer; the newer Flash models took minutes.
 */
const MODELS = ['gemini-3.5-flash', 'gemini-3.5-flash-lite']
/**
 * Each model's turn, together within the route's five minutes: a dense
 * two-page sheet took 3.5 Flash 90 s; Flash-Lite is much faster.
 */
const ATTEMPT_MS = [170_000, 110_000]
const MAX_OUTPUT_TOKENS = 65_536

export function importAvailable(): boolean {
  return !!process.env.GEMINI_API_KEY
}

let client: GoogleGenAI | null = null
function gemini(): GoogleGenAI {
  if (!importAvailable()) throw new Error('Importação de PDF indisponível.')
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
  return client
}

/** The answer's JSON Schema, without the keys Gemini does not take. */
const RESPONSE_SCHEMA = (() => {
  const { $schema: _s, ...schema } = z.toJSONSchema(importResultSchema) as Record<string, unknown>
  return schema
})()

const SYSTEM = `You turn tabletop RPG character sheets (PDF) into templates for Tavernly, a Brazilian app where groups play RPGs online. Players fill the template in the app instead of the PDF.

You get each page as an image and, when the PDF is a fillable form, its form fields: id, page, kind (text, multiline, checkbox, radio, choice), the field's internal name, and the printed words nearest to it. Positions are in PDF points from the top-left of the page.

Return one entry in "fields" per thing a player fills or clicks:
- With form fields: list the ids it uses in "widgets" (usually one; a row of checkboxes for the same thing, like death saves or a trained mark, is one "checkboxes" field with several ids) and set "box" to null. Use every form field once at most. Put form fields that are not part of the character (decoration, page numbers, duplicates) in "skipped" with a short reason.
- Without form fields (a scanned or flat PDF): find the blank spaces a player writes in, set "widgets" to [] and give "box" as {page, x, y, w, h} in percent (0-100) of the page width and height, covering only the writable space, not the printed label.

Field types:
- text: one line. longtext: several lines (notes, background, features).
- number: a number the player writes; or computed with "formula" (read-only). It can also have "roll", what clicking it rolls (a skill total).
- attribute: an ability score with its modifier in the same box ("mod": formula of the modifier, "roll": what clicking rolls). In "faithful" mode, when the PDF has separate boxes for the score and the modifier, use two number fields instead: the score, and the modifier as a computed number (e.g. formula "mod(@forca)").
- resource: current and maximum (hit points, mana, sanity). "widgets": the current-value field first, then the maximum's when there is one. "max": formula of the maximum when the rules compute it; "seat": true only for the main life resource (hit points / vida / PV).
- checkboxes: marks (trained, proficient, death saves, conditions). select: one choice among "options". list: several lines of the same kind (equipment, attacks), with "rows". image: the character portrait. roll: a button that rolls (attacks printed as a dice formula).

Formulas use the keys of other fields: @key, numbers, + - * /, parentheses and the functions floor, ceil, round, min, max, abs and mod (mod(x) = floor((x - 10) / 2), the D&D modifier). An attribute's modifier is also available as @key_mod and a resource's maximum as @key_max. Rolls are dice expressions with formulas in braces: "1d20+{@acrobacia}", "{max(@agilidade,1)}d20kh1+{@luta}", "2d6+{@forca_mod}". Dice are written as in Foundry VTT: NdS with modifiers kh/kl (keep highest/lowest), dh/dl (drop), r/rr (reroll), x/xo (explode), min/max, cs/cf (count successes/failures, e.g. "{@forca}d10cs>=8"), df, sf and ms (margin of success); + - * / and parentheses; pools such as {1d8x,1d6x}kh.
Only write a formula when the rules make the value computed (a modifier, a skill total, a defense) and you know the system's rule or the PDF prints it. Every key a formula uses must be a field you return. When unsure, leave it null and say so in "note".

Keys: short snake_case in Portuguese when the sheet is in Portuguese (forca, destreza, pontos_de_vida, acrobacia), unique. Labels: as printed, in Title Case, up to 60 characters.
"editableBy": "mestre" only for what the game master controls (experience awarded, approvals); everything else "owner".
"confidence": 0 to 1, how sure you are of the field's label, type and formula. Below 0.8 means a person should check it; explain why in "note", in Brazilian Portuguese (e.g. "Ao lado está escrito FOR; pode ser o valor ou só o modificador."). Leave "note" empty when sure.
"system": the RPG system's name as printed or recognised (e.g. "Tormenta20", "Ordem Paranormal", "Call of Cthulhu 7e"), or "Sistema próprio" when unknown.
"formulas": the rules you used to compute values, written like "defesa = 10 + @destreza + @armadura"; source "pdf" when the PDF prints the rule, "ai" when it comes from your knowledge of the system; "note" in Brazilian Portuguese.`

interface InterpretInput {
  mode: ImportMode
  pages: { width: number; height: number; jpeg: Uint8Array }[]
  widgets: PdfWidget[]
  labels: PdfLabel[]
  /** Called as the model writes, with how many fields it has written so far. */
  onProgress?: (fields: number) => void
  signal?: AbortSignal
}

/** The model's reading of the sheet. Throws with a message in Portuguese. */
export async function interpretSheet(input: InterpretInput): Promise<ImportResult> {
  const near = widgetsToNeighbors(input.widgets, input.labels)
  const formFields = input.widgets.map((w) => ({
    id: w.id,
    page: w.page,
    kind: w.kind,
    name: w.name,
    x: Math.round(w.x),
    y: Math.round(w.y),
    w: Math.round(w.w),
    h: Math.round(w.h),
    near: near[w.id] ?? [],
    ...(w.options?.length ? { options: w.options } : {}),
  }))
  const parts: Part[] = []
  input.pages.forEach((page, i) => {
    parts.push({
      text: `Page ${i} (${Math.round(page.width)} × ${Math.round(page.height)} points):`,
    })
    parts.push({
      inlineData: { mimeType: 'image/jpeg', data: Buffer.from(page.jpeg).toString('base64') },
    })
  })
  parts.push({
    text: [
      `Mode: ${input.mode === 'faithful' ? 'faithful (the PDF page stays behind the fields, so fields must match the printed boxes)' : 'clean (Tavernly draws its own sheet at the same positions)'}.`,
      formFields.length
        ? `Form fields (${formFields.length}):\n${JSON.stringify(formFields)}`
        : 'This PDF has no form fields: find the writable spaces on the images and give each a "box".',
    ].join('\n\n'),
  })

  const models = [...new Set([process.env.GEMINI_IMPORT_MODEL, ...MODELS].filter(Boolean))]
  let text = ''
  let finish: FinishReason | undefined
  let blocked = false
  for (const [attempt, model] of (models as string[]).entries()) {
    text = ''
    finish = undefined
    blocked = false
    const timeout = AbortSignal.timeout(ATTEMPT_MS[attempt] ?? 110_000)
    const signal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout
    try {
      const stream = await gemini().models.generateContentStream({
        model,
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction: SYSTEM,
          responseMimeType: 'application/json',
          responseJsonSchema: RESPONSE_SCHEMA,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          // Reading a sheet needs little reasoning; more of it took minutes.
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          abortSignal: signal,
        },
      })
      let reported = 0
      const started = Date.now()
      let firstText = 0
      let usage: unknown = null
      for await (const chunk of stream) {
        if (chunk.promptFeedback?.blockReason) blocked = true
        const piece = chunk.text ?? ''
        if (piece && !firstText) firstText = Date.now() - started
        text += piece
        if (chunk.usageMetadata) usage = chunk.usageMetadata
        finish = chunk.candidates?.[0]?.finishReason ?? finish
        // Each field starts with its "widgets" key: a cheap count while it streams.
        const count = text.split('"widgets"').length - 1
        if (count > reported) {
          reported = count
          input.onProgress?.(count)
        }
      }
      console.info('[sheet import] read by', model, {
        firstTextMs: firstText,
        totalMs: Date.now() - started,
        chars: text.length,
        usage,
      })
      break
    } catch (error) {
      if (input.signal?.aborted) throw error
      const slow = timeout.aborted
      const status = error instanceof ApiError ? error.status : 0
      console.error(
        '[sheet import] Gemini error',
        model,
        slow ? 'too slow' : status,
        String(error).slice(0, 300),
      )
      // Overloaded before writing anything, or too slow: the next model tries.
      const busy = slow || status === 503 || status === 500 || status === 429
      if (busy && (slow || !text) && attempt < models.length - 1) continue
      if (status === 429)
        throw new Error('O limite de leituras da IA acabou por hoje. Tente amanhã.')
      if (busy) throw new Error('A IA está ocupada agora. Tente de novo em alguns minutos.')
      if (status) throw new Error('A IA não conseguiu ler esta ficha. Tente de novo.')
      throw new Error('A IA não respondeu. Tente de novo.')
    }
  }

  if (blocked || finish === FinishReason.SAFETY || finish === FinishReason.PROHIBITED_CONTENT) {
    throw new Error('A IA recusou ler este arquivo.')
  }
  if (finish === FinishReason.MAX_TOKENS) {
    throw new Error('A ficha tem campos demais para ler de uma vez. Importe menos páginas.')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    console.error('[sheet import] not JSON', finish, text.slice(0, 200))
    throw new Error('A resposta da IA veio incompleta. Tente de novo.')
  }
  const result = importResultSchema.safeParse(parsed)
  if (!result.success) {
    console.error('[sheet import] unexpected shape', result.error.issues.slice(0, 5))
    throw new Error('A resposta da IA veio num formato inesperado. Tente de novo.')
  }
  return result.data
}
