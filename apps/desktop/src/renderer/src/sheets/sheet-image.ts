import { toWebp } from '@/lib/webp'

/** Plenty for a portrait on a printed page, and well under the server's 2 MB. */
const MAX_SIDE = 1280

/** A picture picked for a sheet, light enough to send however big the photo was. */
export const sheetImage = async (file: File): Promise<Blob> => (await toWebp(file, MAX_SIDE)).blob
