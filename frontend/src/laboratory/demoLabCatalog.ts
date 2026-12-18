import type { LabTest } from '../sprintWorkflows/model.ts'

// V16 reference catalog for the explicit demo. All requests and results in this mode are synthetic.
export const demoLabCatalog: LabTest[] = [
  { code: 'WBC', name: 'White blood cells (WBC)', unit: '10^3/µL', min: 4, max: 10 },
  { code: 'HGB', name: 'Hemoglobin', unit: 'g/dL', min: 12, max: 17.5 },
  { code: 'PLT', name: 'Platelets', unit: '10^3/µL', min: 150, max: 400 },
  { code: 'GLU', name: 'Fasting glucose', unit: 'mg/dL', min: 70, max: 99 },
  { code: 'HBA1C', name: 'HbA1c', unit: '%', min: 4, max: 5.6 },
  { code: 'UREA', name: 'Urea', unit: 'mg/dL', min: 17, max: 43 },
  { code: 'CREA', name: 'Creatinine', unit: 'mg/dL', min: 0.6, max: 1.2 },
  { code: 'ALT', name: 'Alanine aminotransferase (ALT)', unit: 'U/L', min: 0, max: 40 },
  { code: 'AST', name: 'Aspartate aminotransferase (AST)', unit: 'U/L', min: 0, max: 40 },
  { code: 'NA', name: 'Sodium', unit: 'mmol/L', min: 136, max: 145 },
  { code: 'K', name: 'Potassium', unit: 'mmol/L', min: 3.5, max: 5.1 },
  { code: 'CA', name: 'Calcium', unit: 'mg/dL', min: 8.6, max: 10.2 },
  { code: 'CHOL', name: 'Total cholesterol', unit: 'mg/dL', min: 0, max: 200 },
  { code: 'TG', name: 'Triglycerides', unit: 'mg/dL', min: 0, max: 150 },
  { code: 'TSH', name: 'Thyroid-stimulating hormone (TSH)', unit: 'mIU/L', min: 0.27, max: 4.2 },
  { code: 'CRP', name: 'C-reactive protein (CRP)', unit: 'mg/L', min: 0, max: 5 },
]
