const title = 'Synthetic HMS Community demonstration report'

function pdfContent() {
  const stream = 'BT /F1 14 Tf 36 96 Td (' + title + ') Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 140] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((body, index) => {
    const offset = pdf.length
    pdf += (index + 1) + ' 0 obj\n' + body + '\nendobj\n'
    return offset
  })
  const xref = pdf.length
  return pdf + 'xref\n0 6\n0000000000 65535 f \n'
    + offsets.map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('')
    + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n'
}

export function syntheticReportFile() {
  return new File([pdfContent()], 'synthetic-hms-report.pdf', { type: 'application/pdf' })
}
