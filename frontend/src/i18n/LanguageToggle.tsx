import { Button } from '../components/ui'
import { setLanguage, useLanguage } from './language'
import './language.css'

// Tek tıkla öteki dile geçer. Düğme, geçilecek dili kendi adıyla söyler; açık form ve seçimler korunur.
export function LanguageToggle() {
  const next = useLanguage() === 'tr' ? 'en' : 'tr'
  const label = next === 'tr' ? 'Türkçeye geç' : 'Switch to English'
  return <Button variant="secondary" className="language-toggle" lang={next} aria-label={label + ' (' + next.toUpperCase() + ')'} title={label}
    onClick={() => setLanguage(next)}>{next.toUpperCase()}</Button>
}
