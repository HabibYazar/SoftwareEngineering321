/** For narrow lists: the name without academic titles. The full name stays in the tooltip. */
export const plainName = (name: string) => name.replace(/^(?:(?:Prof|Doç|Dr|Uzm|Op|Öğr|Gör|Arş)\.\s*|Üyesi\s+)+/u, '') || name

/** The directory joins the name and department into one label. */
export function splitDoctor(label: string) {
  const at = label.lastIndexOf(' · ')
  return at < 0 ? { name: label, department: '' } : { name: label.slice(0, at), department: label.slice(at + 3) }
}
