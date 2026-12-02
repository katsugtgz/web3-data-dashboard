/** Minimal RFC-4180 reader shared by the export tests: quotes, doubled quotes, CRLF, and line breaks inside quoted cells. */
export function parseCsv(text: string): string[][] {
  const body = text.endsWith('\r\n') ? text.slice(0, -2) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (inQuotes) {
      if (ch === '"') {
        if (body[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        const next = body[i + 1];
        if (next !== undefined && next !== ',' && next !== '\r' && next !== '\n') {
          throw new Error('Unexpected character after closing CSV quote');
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      if (field.length > 0) {
        throw new Error('Unexpected quote inside unquoted CSV field');
      }
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === ',') {
      row.push(field);
      field = '';
      i += 1;
      continue;
    }
    if (ch === '\r' && body[i + 1] === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += 2;
      continue;
    }
    field += ch;
    i += 1;
  }
  if (inQuotes) {
    throw new Error('Unterminated quoted CSV field');
  }
  row.push(field);
  rows.push(row);
  return rows;
}
