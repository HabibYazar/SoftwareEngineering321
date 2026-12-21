// Grafiklerin çizimden bağımsız hesapları.
export interface Scale { max: number; ticks: number[] }

// Eksen temiz sayılarda biter: 1, 2, 5 ve 10'un katları. Sayım verisinde ondalık adım kullanılmaz.
export function niceScale(largest: number, steps = 4, integer = true): Scale {
  if (!(largest > 0)) return { max: 1, ticks: [0, 1] }
  const rough = largest / Math.max(1, steps)
  const power = 10 ** Math.floor(Math.log10(rough))
  const factor = rough / power
  let step = (factor <= 1 ? 1 : factor <= 2 ? 2 : factor <= 5 ? 5 : 10) * power
  if (integer) step = Math.max(1, Math.round(step))
  const count = Math.ceil(largest / step - 1e-9)
  const ticks = Array.from({ length: count + 1 }, (_, index) => Number((index * step).toFixed(6)))
  return { max: ticks[ticks.length - 1], ticks }
}

// Sığan kadar etiket, eşit aralıkla; ilk ve mümkünse son nokta görünür.
export function labelIndexes(count: number, fitting: number) {
  if (count <= 0) return []
  const visible = Math.max(1, Math.floor(fitting))
  if (count <= visible) return Array.from({ length: count }, (_, index) => index)
  if (visible === 1) return [0]
  const step = Math.ceil((count - 1) / (visible - 1))
  const indexes: number[] = []
  for (let index = count - 1; index >= 0; index -= step) indexes.unshift(index)
  return indexes
}

export interface Arc { start: number; end: number }

export function donutArcs(values: number[]): Arc[] {
  const total = values.reduce((sum, value) => sum + value, 0)
  let position = 0
  return values.map(value => {
    const start = position
    if (total > 0) position += value / total
    return { start, end: position }
  })
}

export function arcPath(radius: number, inner: number, { start, end }: Arc) {
  // Tam daire tek yay olarak çizilemez; yok sayılacak kadar küçük bir açı bırakılır.
  const last = end - start >= 1 ? start + 0.99999 : end
  const point = (distance: number, turn: number) => {
    const angle = turn * 2 * Math.PI - Math.PI / 2
    return (distance * Math.cos(angle)).toFixed(3) + ' ' + (distance * Math.sin(angle)).toFixed(3)
  }
  const large = last - start > 0.5 ? 1 : 0
  return `M${point(radius, start)}A${radius} ${radius} 0 ${large} 1 ${point(radius, last)}L${point(inner, last)}A${inner} ${inner} 0 ${large} 0 ${point(inner, start)}Z`
}

export interface FiveNumbers { min: number; q1: number; median: number; q3: number; max: number }

export function fiveNumbers(values: number[]): FiveNumbers | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const at = (share: number) => {
    const position = share * (sorted.length - 1)
    const low = Math.floor(position)
    return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (position - low)
  }
  return { min: sorted[0], q1: at(0.25), median: at(0.5), q3: at(0.75), max: sorted[sorted.length - 1] }
}

export interface Bin { from: number; to: number; count: number }

// Eşit genişlikte aralıklar; üst sınır yalnızca son aralığa dahildir.
export function histogram(values: number[], width: number): Bin[] {
  if (!values.length || !(width > 0)) return []
  const first = Math.floor(Math.min(...values) / width)
  const last = Math.max(first, Math.ceil(Math.max(...values) / width) - 1)
  const bins = Array.from({ length: last - first + 1 }, (_, index) => ({ from: (first + index) * width, to: (first + index + 1) * width, count: 0 }))
  for (const value of values) bins[Math.min(bins.length - 1, Math.floor(value / width) - first)].count++
  return bins
}
