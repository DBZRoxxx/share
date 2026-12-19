import {
  formatInviteCode,
  normalizeInviteCode,
  portalInviteDeepLink,
  type InvitePreview,
} from '@share/shared/portal'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getDb } from '@/db'
import { DownloadButton } from '@/components/download-button'
import { Logo } from '@/components/logo'
import { OpenInApp } from '@/components/open-in-app'
import { invitePreview } from '@/lib/portals/invite-preview'
import { getLatestRelease } from '@/lib/releases'

type Props = { params: Promise<{ code: string }> }

async function preview(raw: string): Promise<InvitePreview | null> {
  const code = normalizeInviteCode(decodeURIComponent(raw))
  const db = getDb()
  if (!code || !db) return null
  return invitePreview(db, code, null).catch(() => null)
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await preview((await params).code)
  return {
    title: found ? `Convite: ${found.portal.name}` : 'Convite para um Portal',
    description: 'Você foi convidado para um Portal no Tavernly: voz, vídeo, texto e mesas de RPG.',
    robots: { index: false },
  }
}

const REASON: Partial<Record<InvitePreview['state'], string>> = {
  expired: 'Este convite expirou. Peça um novo para quem te chamou.',
  exhausted: 'Este convite já foi usado o máximo de vezes. Peça um novo.',
  revoked: 'Este convite foi cancelado. Peça um novo.',
}

/** The web side of a Portal invite: who it is for, then hands off to the app. */
export default async function PortalInvitePage({ params }: Props) {
  const found = await preview((await params).code)
  if (!found) notFound()
  const release = await getLatestRelease()
  const { portal, inviter } = found
  const problem = REASON[found.state]

  return (
    <main className="flex min-h-dvh items-center justify-center px-6 py-16">
      <div className="border-border bg-surface w-full max-w-md rounded-3xl border p-8 text-center shadow-2xl shadow-black/40">
        <Logo className="mx-auto size-10" />
        <p className="text-muted mt-6 text-xs font-semibold tracking-widest uppercase">
          Convite para Portal
        </p>
        <div className="mt-4 flex justify-center">
          {portal.iconUrl ? (
            <img src={portal.iconUrl} alt="" className="size-20 rounded-full object-cover" />
          ) : (
            <span
              className="flex size-20 items-center justify-center rounded-full text-2xl font-bold text-white"
              style={{ background: `hsl(${portal.iconHue} 40% 32%)` }}
              aria-hidden="true"
            >
              {initials(portal.name)}
            </span>
          )}
        </div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight break-words">{portal.name}</h1>
        {inviter && (
          <p className="text-muted mt-1 text-sm">
            <strong className="text-fg">{inviter.nickname}</strong> te chamou
          </p>
        )}
        {portal.description && <p className="text-muted mt-3 text-sm">{portal.description}</p>}
        <p className="text-muted mt-3 text-xs">
          {portal.memberCount} {portal.memberCount === 1 ? 'membro' : 'membros'} · código{' '}
          <span className="text-fg font-mono">{formatInviteCode(found.code)}</span>
        </p>

        {problem ? (
          <p className="mt-6 text-sm font-medium text-red-400">{problem}</p>
        ) : (
          <OpenInApp deepLink={portalInviteDeepLink(found.code)} />
        )}

        <div className="border-border mt-8 border-t pt-6">
          <p className="text-muted text-sm">Ainda não tem o app?</p>
          <div className="mt-3 flex justify-center">
            <DownloadButton release={release} size="md" />
          </div>
          <p className="text-muted mt-4 text-xs">
            Depois de instalar e entrar com Google ou Discord, volte aqui e clique em{' '}
            <strong className="text-fg">Abrir no app</strong>, ou cole o código em Meus Portais.
          </p>
        </div>
      </div>
    </main>
  )
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/)
  const letters = words.length > 1 ? words[0]![0]! + words[1]![0]! : name.slice(0, 2)
  return letters.toUpperCase()
}
