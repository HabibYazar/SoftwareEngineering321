import type { CSSProperties } from 'react'
import { shiftColors, shiftLabels, shiftState, shiftStateColors, shiftStateLabels, type Shift, type ShiftType } from './model'

export function ShiftTypeLabel({ type }: { type: ShiftType }) {
  return <span className="state-label" style={{ '--swatch': shiftColors[type] } as CSSProperties}>{shiftLabels[type]}</span>
}

export function ShiftStateLabel({ shift }: { shift: Shift }) {
  const state = shiftState(shift)
  return <span className="state-label" style={{ '--swatch': shiftStateColors[state] } as CSSProperties}>{shiftStateLabels[state]}</span>
}
