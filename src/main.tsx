import { createRoot } from 'react-dom/client'
const entry=new URLSearchParams(location.search).get('mode')==='qualification'?import('./ALP0BLab'):import('./App')
void entry.then(({default:App})=>createRoot(document.getElementById('root')!).render(<App/>))
