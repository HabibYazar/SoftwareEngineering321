export function sprintMode(development: boolean, enabled: boolean, mockAuth: boolean) {
  // Geçici oturum hiçbir koşulda gerçek Sprint API istemcisine aktarılmaz.
  if (development && mockAuth) return enabled ? 'demo' : 'unavailable'
  return 'http'
}
