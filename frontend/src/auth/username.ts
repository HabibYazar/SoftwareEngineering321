export function normalizeUsername(value: string) {
  return value.trim().replace(/[İı]/g, 'i').toLowerCase()
}

export const validUsername = /^[a-z0-9._-]{3,50}$/
export const usernameHint = 'Use 3–50 letters, digits, dots, underscores or hyphens.'
