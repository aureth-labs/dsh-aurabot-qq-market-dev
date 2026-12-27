import { hydrateRoot } from 'react-dom/client'
import { listenForButtonHints } from './canvas.js'
import { App } from './App.js'

const data = JSON.parse(document.getElementById('market-data')!.textContent!)
if ('showPopover' in HTMLElement.prototype) listenForButtonHints(document.body)
hydrateRoot(document.getElementById('root')!, <App data={data} />)
