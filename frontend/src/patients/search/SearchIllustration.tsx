import { t } from '../../i18n/language'

// Ad aramasının görseli. Ortadaki küçük örnek, yazılan harflerin adın başıyla eşleştiğini gösterir: "ser" yazınca "Servet" gelir.
// Tema renklerini kullanır ve ağdan dosya istemez.
const result = (x: number, y: number, tone: string, rest: string) => <g transform={`translate(${x} ${y})`}>
  <rect width="142" height="58" rx="9" className="art-card" />
  <circle cx="25" cy="24" r="8" fill={tone} /><path d="M11 46a14 14 0 0 1 28 0Z" fill={tone} />
  <text x="52" y="31" className="art-text"><tspan className="art-match">Ser</tspan>{rest}</text>
  <path d="M54 44h62" className="art-line" />
</g>

export function SearchIllustration() {
  return <svg className="patient-search-art" viewBox="0 0 1200 132" preserveAspectRatio="xMidYMid slice" role="img" aria-label={t('Example: typing ser finds Servet and Sermet')} focusable="false">
    <rect width="1200" height="132" className="art-sky" />
    <path d="M0 104c150-26 300 12 470-6s300-30 460-8 190 10 270-4v46H0Z" className="art-hill" />
    {/* Hastane */}
    <g transform="translate(64 26)">
      <rect y="34" width="76" height="72" rx="4" className="art-card" /><rect x="152" y="34" width="76" height="72" rx="4" className="art-card" />
      <rect x="64" y="6" width="100" height="100" rx="5" className="art-tower" />
      <path d="M108 18h12v11h11v12h-11v11h-12V41H97V29h11Z" className="art-cross" />
      <path d="M12 48h14v12H12zM36 48h14v12H36zM12 72h14v12H12zM36 72h14v12H36zM178 48h14v12h-14zM202 48h14v12h-14zM178 72h14v12h-14zM202 72h14v12h-14zM78 64h16v12H78zM134 64h16v12h-16z" className="art-window" />
      <path d="M103 106V80h22v26Z" className="art-window" />
    </g>
    <g className="art-tree"><path d="M322 132V96" /><circle cx="322" cy="86" r="15" /><path d="M352 132v-24" /><circle cx="352" cy="102" r="10" /></g>
    {/* Örnek: yazılan harfler ve adı bu harflerle başlayan hastalar */}
    <g transform="translate(396 44)">
      <rect width="118" height="44" rx="9" className="art-field" />
      <circle cx="21" cy="20" r="6.5" className="art-glyph" /><path d="m26 25 6 6" className="art-glyph" />
      <text x="44" y="29" className="art-text">ser</text><path d="M84 12v20" className="art-caret" />
    </g>
    <path d="M526 66h26m-8-8 8 8-8 8" className="art-glyph" />
    {result(566, 46, 'var(--series-1)', 'vet')}{result(728, 18, 'var(--series-4)', 'met')}
    <g className="art-lens"><circle cx="650" cy="69" r="37" /><path d="m677 96 24 24" /></g>
    {/* Nabız çizgisi */}
    <path d="M884 70h74l10-22 16 48 14-60 14 50 8-16h52l9-14 11 14h108" className="art-pulse" />
    <circle cx="1134" cy="28" r="5" className="art-dot" /><circle cx="916" cy="30" r="4" className="art-dot" />
  </svg>
}
