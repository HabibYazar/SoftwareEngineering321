// Carries one bed from a link to the ward page. It stays in memory, so no bed id reaches the address bar.
let wanted = ''
export const requestBed = (id: string) => { wanted = id }
export const requestedBed = () => wanted
