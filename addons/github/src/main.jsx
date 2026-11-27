import { QgProvider } from '@qg/ui/chakra'
import { createRoot } from 'react-dom/client'
import '@qg/ui/tokens.css'
import '@qg/ui/shell.css'
import '@qg/ui/patterns.css'
import '@qg/ui/settings.css'
import './module.css'
import VeilleModule from './Module.jsx'

createRoot(document.getElementById('root')).render(
  <QgProvider><div className="veille-root"><VeilleModule /></div></QgProvider>,
)
