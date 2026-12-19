import type { Metadata, Viewport } from 'next'
import { Fraunces, Inter } from 'next/font/google'
import './globals.css'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })
// The brand's display face (titles), as in the desktop app.
const fraunces = Fraunces({ subsets: ['latin'], variable: '--font-fraunces' })

export const metadata: Metadata = {
  title: { default: 'Tavernly — sua mesa de RPG com os amigos', template: '%s · Tavernly' },
  description:
    'Mesa virtual de RPG para jogar com os amigos: voz, mapa, dados 3D e fichas no mesmo app. É só chamar o grupo.',
}

export const viewport: Viewport = {
  themeColor: '#14100c',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${inter.variable} ${fraunces.variable}`}>
      <body className="min-h-dvh font-sans">{children}</body>
    </html>
  )
}
