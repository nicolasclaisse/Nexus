import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@qg/ui/tokens.css'
import '@qg/ui/shell.css'
import '@qg/ui/patterns.css'
import './styles.css'
import App from './App.jsx'
import HoverPanel from './HoverPanel.jsx'
import { QgProvider } from '@qg/ui/chakra'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QgProvider>{window.qgDesktop?.platform === 'electron' && location.pathname === '/hover-panel' ? <HoverPanel /> : <App />}</QgProvider>
  </StrictMode>,
)
