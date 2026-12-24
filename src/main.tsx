import '@fontsource/barlow-semi-condensed/500.css'
import '@fontsource/barlow-semi-condensed/600.css'
import './ui/styles.css'
import { createRoot } from 'react-dom/client'
import { App } from './ui/App'
import { boot } from './ui/fileActions'
import { installKeyboard } from './ui/keyboard'

// Canvas text needs the font before the first draw.
void Promise.all([boot(), document.fonts.load('500 11px "Barlow Semi Condensed"').catch(() => {})]).then(() => {
  installKeyboard()
  createRoot(document.getElementById('root')!).render(<App />)
})
