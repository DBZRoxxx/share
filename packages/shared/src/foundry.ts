/**
 * Foundry VTT at a mesa: the Mestre pastes the address of the Foundry server
 * the group plays on (their own, behind Radmin/Hamachi/a tunnel, or a game on
 * The Forge) and everyone at the mesa opens it inside Share.
 */

export const FOUNDRY_URL_MAX = 500

/** The Forge's plans, for Mestres without a server. */
export const FORGE_PLANS_URL = 'https://forge-vtt.com/plans'

export type FoundryHost =
  /** A game on The Forge (forge-vtt.com). */
  | 'forge'
  /** Any other server: the Mestre's machine, a VPN like Radmin or Hamachi, a tunnel, a host. */
  | 'server'

export interface FoundryAddress {
  /** What Share opens: normalised, without credentials or a fragment. */
  url: string
  host: FoundryHost
  /** Host and port, to show ("26.14.2.9:30000", "minha-mesa.forge-vtt.com"). */
  label: string
  /** A caveat worth showing the Mestre (the address works, but maybe not for everyone). */
  warning: string | null
}

/** Foundry pages that are not the server's root: pasting one means the server itself. */
const FOUNDRY_PAGES = /\/(join|game|setup|auth|license|players|stream)\/?$/i

const isForge = (hostname: string) =>
  hostname === 'forge-vtt.com' || hostname.endsWith('.forge-vtt.com')

function privateWarning(hostname: string): string | null {
  if (
    hostname === 'localhost' ||
    hostname === '0.0.0.0' ||
    /^127\./.test(hostname) ||
    hostname === '[::1]'
  ) {
    return 'Este endereço só funciona no seu computador. Para os jogadores, use o IP do Radmin ou Hamachi, um túnel (como o do Cloudflare) ou o endereço público do servidor.'
  }
  if (
    /^10\./.test(hostname) ||
    /^192\.168\./.test(hostname) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(hostname)
  ) {
    return 'Este é um endereço da rede local: só quem estiver na mesma rede (mesma casa ou mesmo Wi-Fi) consegue entrar.'
  }
  return null
}

/**
 * Checks and normalises what the Mestre pasted. Accepts addresses without a
 * scheme ("26.14.2.9:30000" becomes http://…), drops Foundry page paths
 * (/join, /game) so everyone lands on the join screen, and refuses anything
 * that is not a plain http(s) address.
 */
export function parseFoundryUrl(input: string): FoundryAddress | { error: string } {
  const raw = input.trim()
  if (!raw) return { error: 'Cole o endereço do servidor do Foundry.' }
  if (raw.length > FOUNDRY_URL_MAX) return { error: 'Endereço longo demais.' }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`
  let parsed: URL
  try {
    parsed = new URL(withScheme)
  } catch {
    return { error: 'Isso não parece um endereço. Exemplo: http://26.14.2.9:30000' }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { error: 'Use um endereço http:// ou https://.' }
  }
  if (parsed.username || parsed.password) {
    return { error: 'Tire o usuário e a senha do endereço: cada um entra no Foundry com o seu.' }
  }
  if (!parsed.hostname) return { error: 'Falta o servidor no endereço.' }
  parsed.hash = ''
  const forge = isForge(parsed.hostname)
  if (!forge) parsed.pathname = parsed.pathname.replace(FOUNDRY_PAGES, '/')
  const url = parsed.toString().replace(/\/$/, '')
  return {
    url,
    host: forge ? 'forge' : 'server',
    label: parsed.host,
    warning: forge ? null : privateWarning(parsed.hostname),
  }
}

/** The address of a mesa's Foundry, as the API sends it (null when the mesa has none). */
export function foundryAddress(url: string | null): FoundryAddress | null {
  if (!url) return null
  const parsed = parseFoundryUrl(url)
  return 'error' in parsed ? null : parsed
}
