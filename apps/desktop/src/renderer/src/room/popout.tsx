import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PortalContainer } from '@/components/ui/portal-container'

/** Copies the app's CSS into a pop-out document so Tailwind classes work there. */
function copyStyles(target: Document) {
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const css = Array.from(sheet.cssRules)
        .map((r) => r.cssText)
        .join('\n')
        // Fonts and images are relative to the CSS file they came from.
        .replace(/url\("(?![a-z]+:|#)([^"]+)"\)/gi, (_, path: string) => {
          return `url("${new URL(path, sheet.href ?? document.baseURI).href}")`
        })
      const style = target.createElement('style')
      style.textContent = css
      target.head.appendChild(style)
    } catch {
      // Cross-origin sheet; not ours.
    }
  }
}

/**
 * Makes the window's elements count as this app's `Node`s. Each window has
 * classes of its own, and the menus and dialogs ignore a click outside them on
 * something that is not `instanceof Node`: in a separate window they never closed.
 */
function joinNodes(win: Window) {
  const theirs = (win as Window & typeof globalThis).Node
  if (theirs !== Node) Object.setPrototypeOf(theirs.prototype, Node.prototype)
}

/**
 * Renders children into a separate native window (opened by the main process
 * via setWindowOpenHandler). Closing the window calls `onClose`; unmounting
 * closes the window.
 */
export function PopoutWindow({
  id,
  title,
  raise = 0,
  onClose,
  children,
}: {
  id: string
  title: string
  /** Changing it brings the window to the front. */
  raise?: number
  onClose: () => void
  children: ReactNode
}) {
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const winRef = useRef<Window | null>(null)

  useEffect(() => {
    const name = `popout-${id.replace(/[^\w-]/g, '_')}`
    const win = window.open('about:blank', name, 'width=1280,height=760')
    if (!win) {
      onClose()
      return
    }
    const doc = win.document
    doc.title = title
    doc.documentElement.lang = 'pt-BR'
    doc.documentElement.style.colorScheme = 'dark'
    copyStyles(doc)
    joinNodes(win)
    doc.body.style.margin = '0'
    doc.body.style.background = '#000'
    doc.body.style.overflow = 'hidden'
    const root = doc.createElement('div')
    root.style.cssText = 'position:fixed;inset:0'
    doc.body.appendChild(root)
    winRef.current = win
    // Syncing with an external system (the native window we just opened).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setContainer(root)

    const handleUnload = () => onClose()
    win.addEventListener('pagehide', handleUnload)
    // The app reloading (an interface update) leaves nobody to draw in it.
    const closeWithApp = () => win.close()
    window.addEventListener('pagehide', closeWithApp)
    return () => {
      window.removeEventListener('pagehide', closeWithApp)
      win.removeEventListener('pagehide', handleUnload)
      winRef.current = null
      win.close()
    }
    // onClose/title are intentionally captured once per window.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  useEffect(() => {
    if (winRef.current) winRef.current.document.title = title
  }, [container, title])

  useEffect(() => {
    winRef.current?.focus()
  }, [raise])

  return container
    ? createPortal(
        <PortalContainer.Provider value={container}>{children}</PortalContainer.Provider>,
        container,
      )
    : null
}
