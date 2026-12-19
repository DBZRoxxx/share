import { setLogLevel } from 'livekit-client'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource/fraunces/600.css'
import '@fontsource/fraunces/700.css'
import { App } from './App'
import './styles.css'

setLogLevel(import.meta.env.DEV ? 'info' : 'warn')

const root = document.getElementById('root')
if (!root) throw new Error('#root not found')

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
