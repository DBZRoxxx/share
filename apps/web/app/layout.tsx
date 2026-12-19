import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })

export const metadata: Metadata = {
  title: { default: 'Tavernly — sua mesa de RPG com os amigos', template: '%s · Tavernly' },
  description:
    'Mesa virtual de RPG para jogar com os amigos: voz, vídeo, dados 3D, fichas e mapa. É só mandar o link.',
}

export const viewport: Viewport = {
  themeColor: '#0a0b10',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={inter.variable}>
      <body className="min-h-dvh font-sans">{children}</body>
    </html>
  )
}
