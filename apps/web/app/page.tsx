import { Dices, Map as MapIcon, Mic, Music, ScrollText, Users } from 'lucide-react'
import { DownloadButton } from '@/components/download-button'
import { Logo } from '@/components/logo'
import { getLatestRelease } from '@/lib/releases'

export const revalidate = 600

const FEATURES = [
  {
    icon: Users,
    title: 'Seu grupo, seu Portal',
    text: 'Canais de texto e de voz, mesas e cargos para o mestre e os jogadores, tudo num lugar só.',
  },
  {
    icon: Dices,
    title: 'Dados à vista de todos',
    text: 'Rolagens em 3D que a mesa inteira vê acontecer, com vantagem, desvantagem e a notação que você já usa.',
  },
  {
    icon: MapIcon,
    title: 'Mapa com tokens e névoa',
    text: 'Monte a cena com grade, tokens e névoa de guerra. Dá para importar mapas do Dungeon Alchemist.',
  },
  {
    icon: ScrollText,
    title: 'Fichas na mesa',
    text: 'Importe a ficha em PDF e jogue com ela no app, do jeito que o seu sistema pede.',
  },
  {
    icon: Mic,
    title: 'Voz limpa, tela em Full HD',
    text: 'Supressão de ruído por IA na voz e tela compartilhada em até 1080p a 60 fps, com áudio.',
  },
  {
    icon: Music,
    title: 'Trilha e efeitos',
    text: 'Música do YouTube tocando para todos ao mesmo tempo e um painel de sons para a hora do crítico.',
  },
]

export default async function HomePage() {
  const release = await getLatestRelease()

  return (
    <main className="relative overflow-hidden">
      {/* Lantern light behind the hero. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 -top-48 h-[560px] bg-[radial-gradient(ellipse_at_center,rgba(224,164,58,0.14),transparent_62%)]"
      />

      <header className="relative mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <div className="flex items-center gap-2.5">
          <Logo className="size-9" />
          <span className="font-display text-xl font-bold">Tavernly</span>
        </div>
        <div className="hidden sm:block">
          <DownloadButton release={release} size="md" showMeta={false} />
        </div>
      </header>

      <section className="relative mx-auto grid max-w-6xl items-center gap-14 px-6 pt-10 pb-20 md:grid-cols-[1fr_1.05fr] md:pt-20">
        <div className="text-center sm:text-left">
          <p className="text-accent text-sm font-semibold tracking-[0.14em] uppercase">
            Mesa virtual de RPG para Windows
          </p>
          <h1 className="font-display mt-4 text-5xl leading-[1.05] font-bold text-balance sm:text-6xl">
            Puxe uma cadeira. <span className="text-accent">A mesa é do seu grupo.</span>
          </h1>
          <p className="text-muted mt-6 max-w-xl text-lg leading-relaxed text-pretty">
            Voz, mapa, dados e fichas no mesmo app. Chame o grupo para o seu Portal, abram uma mesa
            e joguem como se estivessem todos em volta dela.
          </p>
          <div className="mt-8 flex justify-center sm:justify-start">
            <DownloadButton release={release} />
          </div>
          <p className="text-muted mt-4 text-sm">Entre com a sua conta do Discord ou do Google.</p>
        </div>

        <TablePreview />
      </section>

      <section className="relative mx-auto max-w-6xl px-6 pb-20" aria-labelledby="features-title">
        <h2 id="features-title" className="font-display text-3xl font-bold">
          Tudo o que a sessão precisa
        </h2>
        <p className="text-muted mt-2">
          Funciona com D&amp;D 5e (SRD) e com o sistema próprio do seu grupo.
        </p>
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <li key={title} className="border-border bg-surface rounded-2xl border p-6">
              <span className="border-border bg-surface-2 text-accent flex size-11 items-center justify-center rounded-xl border">
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <h3 className="font-display mt-4 text-lg font-bold">{title}</h3>
              <p className="text-muted mt-1.5 text-[15px] leading-relaxed">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="relative mx-auto max-w-3xl px-6 pb-24" aria-labelledby="install-title">
        <h2 id="install-title" className="font-display text-3xl font-bold">
          Como começar
        </h2>
        <ol className="mt-6 space-y-4">
          <Step n={1} title="Baixe o instalador">
            Clique em <strong className="text-fg">Baixar para Windows</strong> e abra o arquivo
            baixado (<code className="text-fg">Tavernly-Setup-x.y.z.exe</code>). Ele instala em
            segundos, sem pedir administrador, e o app se atualiza sozinho.
          </Step>
          <Step n={2} title="Se aparecer o aviso azul do Windows">
            O app ainda não tem assinatura digital paga, então o SmartScreen pode avisar. Clique em{' '}
            <strong className="text-fg">Mais informações</strong> e depois em{' '}
            <strong className="text-fg">Executar assim mesmo</strong>. Isso só acontece na
            instalação.
          </Step>
          <Step n={3} title="Entre e chame o grupo">
            Entre com o Discord ou o Google, crie um Portal e mande o convite. Quem clicar no link
            cai direto nele, pronto para a primeira sessão.
          </Step>
        </ol>
      </section>

      <footer className="border-border text-muted border-t px-6 py-10 text-center text-sm">
        <div className="flex items-center justify-center gap-2">
          <Logo className="size-6" />
          <span className="font-display text-fg font-bold">Tavernly</span>
        </div>
        <p className="mt-3">
          Antes se chamava Share. Sua conta, seus Portais e suas mesas continuam os mesmos.
        </p>
      </footer>
    </main>
  )
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="border-border bg-surface flex gap-4 rounded-2xl border p-5">
      <span className="bg-accent/15 text-accent font-display flex size-9 shrink-0 items-center justify-center rounded-full font-bold">
        {n}
      </span>
      <div>
        <h3 className="font-semibold">{title}</h3>
        <p className="text-muted mt-1 text-sm leading-relaxed">{children}</p>
      </div>
    </li>
  )
}

/** Tokens on the preview map: grid cell (column, row), initial and ring color. */
const TOKENS = [
  { col: 2, row: 3, initial: 'B', ring: '#e0a43a' },
  { col: 3, row: 4, initial: 'L', ring: '#7fbf8f' },
  { col: 1, row: 4, initial: 'D', ring: '#8fb4e0' },
  { col: 5, row: 3, initial: 'O', ring: '#d9534a' },
]
const SEATS = [
  { initial: 'M', name: 'Mestre', speaking: true },
  { initial: 'B', name: 'Bia', speaking: false },
  { initial: 'L', name: 'Lucas', speaking: false },
  { initial: 'D', name: 'Davi', speaking: false },
]
const CELL = 44

/** Static illustration of a mesa: the map with tokens and fog, a dice roll and the seats. */
function TablePreview() {
  return (
    <div
      aria-hidden="true"
      className="border-border bg-surface overflow-hidden rounded-2xl border shadow-2xl shadow-black/50"
    >
      <div className="border-border flex h-10 items-center gap-2 border-b bg-[#0f0b08] px-3">
        <Logo className="size-5" />
        <span className="font-display text-sm font-bold">Tavernly</span>
        <span className="text-muted ml-2 truncate text-xs">Mesa · As Ruínas de Vel’Ahra</span>
      </div>

      <div className="grid grid-cols-[1fr_132px] sm:grid-cols-[1fr_168px]">
        {/* Map */}
        <div
          className="relative h-[308px] overflow-hidden bg-[#22301f]"
          style={{
            backgroundImage:
              'linear-gradient(rgba(243,233,210,0.07) 1px, transparent 1px), linear-gradient(90deg, rgba(243,233,210,0.07) 1px, transparent 1px)',
            backgroundSize: `${CELL}px ${CELL}px`,
          }}
        >
          {/* A room of the dungeon: stone floor and walls. */}
          <div
            className="absolute rounded-sm border-[3px] border-[#5a4632] bg-[#3a3328]"
            style={{ left: CELL * 0.5, top: CELL * 2.5, width: CELL * 4, height: CELL * 3 }}
          />
          {/* A corridor out of the room, into the dark. */}
          <div
            className="absolute right-0 border-y-[3px] border-[#5a4632] bg-[#3a3328]"
            style={{ left: CELL * 4.5 - 3, top: CELL * 3, height: CELL }}
          />
          {TOKENS.map(({ col, row, initial, ring }) => (
            <span
              key={initial}
              className="text-fg absolute flex items-center justify-center rounded-full bg-[#2a2119] text-sm font-bold"
              style={{
                left: col * CELL + 4,
                top: row * CELL + 4,
                width: CELL - 8,
                height: CELL - 8,
                boxShadow: `0 0 0 3px ${ring}`,
              }}
            >
              {initial}
            </span>
          ))}
          {/* Fog of war over the part nobody has seen yet, drawn over a lurking token. */}
          <div
            className="absolute inset-y-0 right-0 bg-[#0c0907]/85"
            style={{ left: CELL * 5.6 }}
          />
        </div>

        {/* Side panel: the last roll */}
        <div className="border-border flex flex-col gap-3 border-l p-3">
          <span className="text-muted text-[11px] font-semibold tracking-widest uppercase">
            Rolagens
          </span>
          <div className="border-border bg-surface-2 rounded-xl border p-3">
            <span className="text-muted text-xs">Bia · Vantagem</span>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
              <span className="font-display text-accent text-4xl font-bold">25</span>
              <span className="text-muted text-[11px] whitespace-nowrap">2d20kh1+5</span>
            </div>
            <span className="mt-1 block text-xs font-semibold text-[#d08a5a]">
              20 natural · Crítico!
            </span>
          </div>
          <div className="border-border rounded-xl border p-3">
            <span className="text-muted text-xs">Lucas · 1d8 + 3</span>
            <span className="font-display text-fg mt-1 block text-2xl font-bold">9</span>
          </div>
        </div>
      </div>

      {/* Seats at the table */}
      <div className="border-border flex items-center gap-3 border-t px-3 py-3">
        {SEATS.map(({ initial, name, speaking }) => (
          <div key={name} className="flex items-center gap-2">
            <span
              className={`bg-surface-2 text-fg flex size-8 items-center justify-center rounded-full text-xs font-bold ${speaking ? 'ring-2 ring-[#7fbf5f]' : ''}`}
            >
              {initial}
            </span>
            <span className="text-muted text-xs">{name}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
