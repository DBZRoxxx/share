import { itemApi } from '@/lib/item-api'
import { toWebp } from '@/lib/webp'

/** Items are drawn small: a fraction of what a portrait needs. */
const MAX_SIDE = 512

/** Sends a picture picked for an item of a mesa; gives back where it is. */
export const uploadItemImage = async (channelId: string, file: File): Promise<string> =>
  (await itemApi.uploadImage(channelId, (await toWebp(file, MAX_SIDE)).blob)).url
