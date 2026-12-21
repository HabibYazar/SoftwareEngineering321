import type { Clinician } from './types.ts'

// API sadece klinisyen kaydı döndürür. Seçenekler bu kayıtlardaki benzersiz departmanlardan oluşur.
export function listDepartments(clinicians: Clinician[]): string[] {
  return Array.from(new Set(clinicians.map(clinician => clinician.department)))
    .sort((first, second) => first.localeCompare(second))
}

// Arama, aksanlar ve Türkçe noktasız i dâhil olmak üzere adların yazım farklarını tolere eder.
function searchText(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i')
}

export function matchesName(name: string, input: string) {
  const words = searchText(name).split(/\s+/)
  return searchText(input.trim()).split(/\s+/).filter(Boolean).sort((a,b) => b.length - a.length).every(prefix => {
    const index = words.findIndex(word => word.startsWith(prefix))
    if (index < 0) return false
    words.splice(index, 1)
    return true
  })
}

// Filtreli HTTP yanıtında yanlışlıkla gelen diğer departman kayıtlarını da arayüzden çıkarır.
export function filterClinicians(clinicians: Clinician[], department: string | null, query: string): Clinician[] {
  const search = searchText(query.trim())
  return clinicians.filter(clinician =>
    (department === null || clinician.department === department)
    && matchesName(clinician.displayName, search),
  )
}
