function sanitizePdfText(text: string): string {
  return text
    .replace(/[^\x20-\x7E\n]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapLines(text: string, maxChars = 84): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      if ((current + ' ' + word).trim().length <= maxChars) {
        current = (current + ' ' + word).trim();
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export interface StudyMaterialPdfInput {
  title: string;
  departmentName: string;
  subject: string;
  category: string;
  sourceType: string;
  description: string;
  contentBody: string;
  keyConcepts: string[];
  studentName?: string;
}

export function buildStudyMaterialPdf(material: StudyMaterialPdfInput): Buffer {
  const lines: Array<{ text: string; size: number; bold?: boolean }> = [];

  lines.push({ text: 'ETHIO EXIT PREP — AUTHORIZED STUDY RESOURCE', size: 10, bold: true });
  lines.push({ text: `${material.departmentName} | ${material.subject}`, size: 11, bold: true });
  lines.push({ text: '', size: 8 });
  for (const l of wrapLines(material.title, 62)) {
    lines.push({ text: l, size: 16, bold: true });
  }
  lines.push({ text: `Category: ${material.category}  |  Source: ${material.sourceType}`, size: 9 });
  if (material.studentName) {
    lines.push({ text: `Licensed to Subscriber: ${material.studentName}`, size: 9 });
  }
  lines.push({ text: '------------------------------------------------------------------------------------', size: 9 });
  lines.push({ text: 'OVERVIEW', size: 11, bold: true });
  for (const l of wrapLines(material.description, 86)) {
    lines.push({ text: l, size: 10 });
  }
  lines.push({ text: '', size: 8 });
  lines.push({ text: 'STUDY NOTES & CONTENT', size: 11, bold: true });
  for (const l of wrapLines(material.contentBody, 86)) {
    lines.push({ text: l, size: 10 });
  }
  if (material.keyConcepts.length > 0) {
    lines.push({ text: '', size: 8 });
    lines.push({ text: 'KEY CONCEPTS & DEFINITIONS', size: 11, bold: true });
    for (const concept of material.keyConcepts) {
      for (const l of wrapLines(`- ${concept}`, 84)) {
        lines.push({ text: l, size: 10 });
      }
    }
  }

  // Paginate lines (Letter 612 x 792 pt)
  const pages: Array<Array<{ text: string; size: number; bold?: boolean; y: number }>> = [];
  let currentPage: Array<{ text: string; size: number; bold?: boolean; y: number }> = [];
  let y = 744;

  for (const item of lines) {
    const step = item.size + 5;
    if (y - step < 52) {
      pages.push(currentPage);
      currentPage = [];
      y = 744;
    }
    currentPage.push({ ...item, y });
    y -= step;
  }
  if (currentPage.length > 0 || pages.length === 0) {
    pages.push(currentPage);
  }

  const objects: string[] = [];
  // 1: Catalog, 2: Pages, 3: Regular Font, 4: Bold Font
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  const pageObjectIds: number[] = [];
  const nextIdStart = 5;
  for (let i = 0; i < pages.length; i++) {
    pageObjectIds.push(nextIdStart + i * 2);
  }

  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`,
  );
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
  objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');

  pages.forEach((pageLines, idx) => {
    const pageId = nextIdStart + idx * 2;
    const contentId = pageId + 1;

    const streamParts = ['BT'];
    for (const line of pageLines) {
      const fontRef = line.bold ? '/F2' : '/F1';
      streamParts.push(`${fontRef} ${line.size} Tf`);
      streamParts.push(`1 0 0 1 54 ${line.y} Tm`);
      streamParts.push(`(${sanitizePdfText(line.text)}) Tj`);
    }
    streamParts.push(`/F1 8 Tf 1 0 0 1 54 30 Tm (ETHIO EXIT PREP | Page ${idx + 1} of ${pages.length}) Tj`);
    streamParts.push('ET');
    const stream = streamParts.join('\n');

    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );
    objects.push(
      `${contentId} 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream\nendobj\n`,
    );
  });

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }

  const xrefStart = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}
