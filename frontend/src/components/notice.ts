export type Tone = 'success' | 'warning' | 'error'

/** Milliseconds until a notice closes by itself; longer texts stay longer. Warnings and errors stay until they are dismissed. */
export const noticeLifetime = (tone: Tone, message: string) => tone === 'success' ? 5000 + 50 * message.length : null
