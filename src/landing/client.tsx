import { hydrateRoot } from 'react-dom/client'
import { App } from './App.js'

const data = JSON.parse(document.getElementById('market-data')!.textContent!)
hydrateRoot(document.getElementById('root')!, <App data={data} />)
