// Sprint 2: only Male and Female are supported.
export const genderOptions = [
  { value: 'Male', label: 'Male' },
  { value: 'Female', label: 'Female' },
] as const

export function isSupportedGender(value: string): boolean {
  return genderOptions.some(option => option.value === value)
}

export const conditionLabels = { MILD: 'Mild', MODERATE: 'Moderate', ADVANCED: 'Advanced' } as const
