import { Button } from '../components/ui'
import { setLanguage, useLanguage } from './language'
import './language.css'

const names = { en: 'English', tr: 'Türkçe' }
const actions = { en: 'Switch to English', tr: 'Türkçeye geç' }

// Tema seçicisiyle aynı görünüm: iki dil de görünür, etkin dil aria-pressed ile belirtilir. Açık form ve seçimler korunur.
export function LanguageToggle() {
  const current = useLanguage()
  return <div className="theme-toggle language-toggle" role="group" aria-label={current === 'tr' ? 'Dil' : 'Language'}>
    {(['en', 'tr'] as const).map(item => {
      const label = item === current ? names[item] : actions[item]
      return <Button key={item} variant="secondary" lang={item} aria-label={label + ' (' + item.toUpperCase() + ')'} title={label}
        aria-pressed={item === current} onClick={() => setLanguage(item)}>{item.toUpperCase()}</Button>
    })}
  </div>
}
