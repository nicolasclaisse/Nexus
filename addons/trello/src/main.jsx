import { createRoot } from 'react-dom/client'
import { QgProvider } from '@qg/ui/chakra'
import '@qg/ui/tokens.css'
import '@qg/ui/shell.css'
import '@qg/ui/patterns.css'
import '@qg/ui/settings.css'
import './style.css'
import Trello from './Trello.jsx'

createRoot(document.getElementById('root')).render(<QgProvider><div className="trello-root"><Trello /></div></QgProvider>)
