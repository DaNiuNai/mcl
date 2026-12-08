import './assets/styles/ui.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from '@renderer/components/ui/toast'
import { TooltipProvider } from '@renderer/components/ui/tooltip'
import App from './App'

const darkMode = window.matchMedia('(prefers-color-scheme: dark)')
function syncTheme(): void {
  document.documentElement.classList.toggle('dark', darkMode.matches)
}
syncTheme()
darkMode.addEventListener('change', syncTheme)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>
      <Toaster>
        <App />
      </Toaster>
    </TooltipProvider>
  </StrictMode>
)
