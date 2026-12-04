/**
 * OOXML (.xlsx) workbook writer. Pure TypeScript, no dependencies.
 * Three sheets: Tracker, Task Checklist, Summary. Strings are inline
 * (inlineStr) so no sharedStrings part or index bookkeeping is needed.
 */
import { stripControlChars, type ExportDataset, type ExportRow, type ExportTask } from './model';
import { TRACKER_PRIORITY_CSV, TRACKER_STATUS_CSV } from '../trackerTypes';
import { buildZip, utf8 } from './zip';

const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const NS_CT = 'http://schemas.openxmlformats.org/package/2006/content-types';

const STATUSES = ['Pending', 'Ongoing', 'Done', 'Claimed', 'Skipped'] as const;
const PRIORITIES = ['High', 'Medium', 'Low'] as const;

// CellXfs indexes from styles.xml.
const STYLE_HEADER = 1;
const STYLE_PERCENT = 2;

// dxf indexes from styles.xml.
const DXF_PENDING = 0;
const DXF_ONGOING = 1;
const DXF_DONE = 2;
const DXF_CLAIMED = 3;
const DXF_SKIPPED = 4;
const DXF_RISK = 5;

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Untrusted text as an inline string cell. `t="inlineStr"` can never be read
 * as a formula, so no apostrophe prefix; only XML-illegal control characters
 * are stripped.
 */
function textCell(ref: string, raw: string, style?: number): string {
  const text = escapeXml(stripControlChars(raw));
  const s = style === undefined ? '' : ` s="${style}"`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
}

function numText(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 1e6) / 1e6);
}

function numCell(ref: string, value: number): string {
  return `<c r="${ref}"><v>${numText(value)}</v></c>`;
}

/** Formulas are authored here, never sanitized. */
function formulaCell(ref: string, formula: string, style?: number): string {
  const s = style === undefined ? '' : ` s="${style}"`;
  return `<c r="${ref}"${s}><f>${escapeXml(formula)}</f></c>`;
}

function rowXml(r: number, cells: string[]): string {
  return `<row r="${r}">${cells.join('')}</row>`;
}

function headerRow(r: number, labels: readonly string[]): string {
  const cells: string[] = [];
  labels.forEach((label, i) => {
    const col = String.fromCharCode(65 + i);
    cells.push(textCell(`${col}${r}`, label, STYLE_HEADER));
  });
  return rowXml(r, cells);
}

function dxfFill(color: string): string {
  return `<fill><patternFill><bgColor rgb="FF${color}"/></patternFill></fill>`;
}

function cfRule(dxfId: number, priority: number, value: string): string {
  return `<cfRule type="cellIs" dxfId="${dxfId}" priority="${priority}" operator="equal"><formula>${escapeXml(`"${value}"`)}</formula></cfRule>`;
}

/** Valid Date for a restored timestamp, or null when finite but out of range. */
function toDate(ms: number): Date | null {
  if (!Number.isFinite(ms)) return null;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date;
}

function isoDate(ms: number): string {
  const date = toDate(ms);
  return date && ms > 0 ? date.toISOString().slice(0, 10) : '';
}

function workbookXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><sheets><sheet name="Tracker" sheetId="1" r:id="rId1"/><sheet name="Task Checklist" sheetId="2" r:id="rId2"/><sheet name="Summary" sheetId="3" r:id="rId3"/></sheets><calcPr fullCalcOnLoad="1"/></workbook>`;
}

function workbookRelsXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${NS_PKG_REL}"><Relationship Id="rId1" Type="${NS_REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${NS_REL}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${NS_REL}/worksheet" Target="worksheets/sheet3.xml"/><Relationship Id="rId4" Type="${NS_REL}/styles" Target="styles.xml"/></Relationships>`;
}

function rootRelsXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${NS_PKG_REL}"><Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
}

function contentTypesXml(): string {
  const ws = 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml';
  const sheetOverride = (n: number) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${ws}"/>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="${NS_CT}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheetOverride(1)}${sheetOverride(2)}${sheetOverride(3)}</Types>`;
}

function stylesXml(): string {
  const dxfs = ['E2E8F0', 'FEF3C7', 'D1FAE5', 'DBEAFE', 'E5E7EB', 'FEE2E2'].map(dxfFill).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="${NS_MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="9" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="${6}">${dxfs}</dxfs><tableStyles count="0"/></styleSheet>`;
}

const TRACKER_HEADERS = [
  'Project', 'Status', 'Priority', 'Tasks Done', 'Tasks Total', 'Progress', 'Source',
  'Tier', 'Chains', 'Funding', 'Score', 'Deadline', 'Wallet Tag', 'Notes', 'Risk',
  'Link', 'Last Updated', 'Key',
] as const;

function trackerRow(row: ExportRow, r: number, taskLast: number): string {
  // Match checklist rows by the unique key column (I) on both sheets. Project
  // names can repeat and can hold * ? ~ < = >, which break a name match.
  const range = `'Task Checklist'!$I$2:$I$${taskLast}`;
  const doneRange = `'Task Checklist'!$E$2:$E$${taskLast}`;
  const openRange = `'Task Checklist'!$G$2:$G$${taskLast}`;
  // Column layout: D Tasks Done, E Tasks Total. The spec's formula hint had them
  // swapped; done is COUNTIFS on "Done" and "Open", total is COUNTIFS on "Open".
  // Closed tasks stay in the checklist with Status "Closed" and count toward neither.
  return rowXml(r, [
    textCell(`A${r}`, row.project),
    textCell(`B${r}`, row.statusLabel),
    textCell(`C${r}`, row.priorityLabel),
    formulaCell(`D${r}`, `COUNTIFS(${range},$R${r},${doneRange},"Done",${openRange},"Open")`),
    formulaCell(`E${r}`, `COUNTIFS(${range},$R${r},${openRange},"Open")`),
    formulaCell(`F${r}`, `IF(E${r}>0,D${r}/E${r},0)`, STYLE_PERCENT),
    textCell(`G${r}`, row.source),
    textCell(`H${r}`, row.tier),
    textCell(`I${r}`, row.chains),
    textCell(`J${r}`, row.funding),
    row.score === null ? `<c r="K${r}"/>` : numCell(`K${r}`, row.score),
    textCell(`L${r}`, row.deadline),
    textCell(`M${r}`, row.walletTag),
    textCell(`N${r}`, row.notes),
    textCell(`O${r}`, row.risk),
    row.url === null ? textCell(`P${r}`, '') : formulaCell(`P${r}`, `HYPERLINK("${row.url}","Open")`),
    textCell(`Q${r}`, isoDate(row.updatedAt)),
    textCell(`R${r}`, row.key),
  ]);
}

function sheet1Xml(rows: readonly ExportRow[], taskLast: number): string {
  const last = Math.max(1, rows.length + 1);
  const body = [headerRow(1, TRACKER_HEADERS)];
  rows.forEach((row, i) => body.push(trackerRow(row, i + 2, taskLast)));

  const validations = last >= 2
    ? `<dataValidations count="2"><dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="B2:B${last}"><formula1>${escapeXml(`"${TRACKER_STATUS_CSV}"`)}</formula1></dataValidation><dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="C2:C${last}"><formula1>${escapeXml(`"${TRACKER_PRIORITY_CSV}"`)}</formula1></dataValidation></dataValidations>`
    : '';
  const conditional = last >= 2
    ? `<conditionalFormatting sqref="B2:B${last}">${cfRule(DXF_PENDING, 1, 'Pending')}${cfRule(DXF_ONGOING, 2, 'Ongoing')}${cfRule(DXF_DONE, 3, 'Done')}${cfRule(DXF_CLAIMED, 4, 'Claimed')}${cfRule(DXF_SKIPPED, 5, 'Skipped')}</conditionalFormatting><conditionalFormatting sqref="O2:O${last}">${cfRule(DXF_RISK, 6, 'RISK')}</conditionalFormatting>`
    : '';

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${NS_MAIN}"><dimension ref="A1:R${last}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><sheetData>${body.join('')}</sheetData><autoFilter ref="A1:R${last}"/>${conditional}${validations}</worksheet>`;
}

const TASK_HEADERS = ['Project', 'Task', 'Kind', 'Type', 'Done', 'Cost', 'Open/Closed', 'Task URL', 'Key'] as const;

function taskRow(task: ExportTask, key: string, r: number): string {
  return rowXml(r, [
    textCell(`A${r}`, task.project),
    textCell(`B${r}`, task.title),
    textCell(`C${r}`, task.kind),
    textCell(`D${r}`, task.type),
    textCell(`E${r}`, task.done ? 'Done' : 'Pending'),
    task.cost === null ? `<c r="F${r}"/>` : numCell(`F${r}`, task.cost),
    textCell(`G${r}`, task.closed ? 'Closed' : 'Open'),
    textCell(`H${r}`, task.url ?? ''),
    textCell(`I${r}`, key),
  ]);
}

function sheet2Xml(rows: readonly ExportRow[]): string {
  const body: string[] = [headerRow(1, TASK_HEADERS)];
  rows.forEach(row => row.tasks.forEach(task => body.push(taskRow(task, row.key, body.length + 1))));
  const last = Math.max(1, body.length);

  const validations = last >= 2
    ? `<dataValidations count="1"><dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="E2:E${last}"><formula1>"Done,Pending"</formula1></dataValidation></dataValidations>`
    : '';
  const conditional = last >= 2
    ? `<conditionalFormatting sqref="E2:E${last}">${cfRule(DXF_DONE, 1, 'Done')}${cfRule(DXF_PENDING, 2, 'Pending')}</conditionalFormatting>`
    : '';

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${NS_MAIN}"><dimension ref="A1:I${last}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><sheetData>${body.join('')}</sheetData><autoFilter ref="A1:I${last}"/>${conditional}${validations}</worksheet>`;
}

function sheet3Xml(dataset: ExportDataset, trackerLast: number, taskLast: number): string {
  const rows: string[] = [];
  rows.push(headerRow(1, ['Status', 'Count', 'Share']));
  STATUSES.forEach((status, i) => {
    const r = 2 + i;
    rows.push(rowXml(r, [
      textCell(`A${r}`, status),
      formulaCell(`B${r}`, `COUNTIF(Tracker!$B$2:$B$${trackerLast},"${status}")`),
      formulaCell(`C${r}`, `IF($B$7>0,B${r}/$B$7,0)`, STYLE_PERCENT),
    ]));
  });
  rows.push(rowXml(7, [
    textCell('A7', 'Total'),
    formulaCell('B7', 'SUM(B2:B6)'),
    formulaCell('C7', 'IF($B$7>0,B7/$B$7,0)', STYLE_PERCENT),
  ]));

  rows.push(headerRow(9, ['Priority', 'Count', 'Share']));
  PRIORITIES.forEach((priority, i) => {
    const r = 10 + i;
    rows.push(rowXml(r, [
      textCell(`A${r}`, priority),
      formulaCell(`B${r}`, `COUNTIF(Tracker!$C$2:$C$${trackerLast},"${priority}")`),
      formulaCell(`C${r}`, `IF($B$13>0,B${r}/$B$13,0)`, STYLE_PERCENT),
    ]));
  });
  rows.push(rowXml(13, [
    textCell('A13', 'Total'),
    formulaCell('B13', 'SUM(B10:B12)'),
    formulaCell('C13', 'IF($B$13>0,B13/$B$13,0)', STYLE_PERCENT),
  ]));

  const taskRange = `'Task Checklist'!`;
  const openOnly = `${taskRange}$G$2:$G$${taskLast},"Open"`;
  rows.push(headerRow(15, ['Checklist', 'Count']));
  rows.push(rowXml(16, [
    textCell('A16', 'Tasks done'),
    formulaCell('B16', `COUNTIFS(${taskRange}$E$2:$E$${taskLast},"Done",${openOnly})`),
  ]));
  rows.push(rowXml(17, [
    textCell('A17', 'Tasks total'),
    formulaCell('B17', `COUNTIFS(${taskRange}$I$2:$I$${taskLast},"<>",${openOnly})`),
  ]));
  rows.push(rowXml(18, [
    textCell('A18', 'Overall completion'),
    formulaCell('B18', 'IF(B17>0,B16/B17,0)', STYLE_PERCENT),
  ]));

  rows.push(rowXml(20, [textCell('A20', 'Export source'), textCell('B20', 'web3-radar-tracker')]));
  rows.push(rowXml(21, [textCell('A21', 'Scope'), textCell('B21', dataset.scope)]));
  const generated = toDate(dataset.generatedAt);
  rows.push(rowXml(22, [textCell('A22', 'Generated'), textCell('B22', generated && dataset.generatedAt > 0 ? generated.toISOString() : '')]));

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${NS_MAIN}"><dimension ref="A1:C22"/><sheetFormatPr defaultRowHeight="15"/><sheetData>${rows.join('')}</sheetData></worksheet>`;
}

/** Builds the .xlsx bytes for one export dataset. */
export function buildXlsx(dataset: ExportDataset): Uint8Array {
  const taskCount = dataset.rows.reduce((sum, row) => sum + row.tasks.length, 0);
  const taskLast = Math.max(2, taskCount + 1);
  const trackerLast = Math.max(2, dataset.rows.length + 1);

  const entries = [
    { path: '[Content_Types].xml', data: utf8(contentTypesXml()) },
    { path: '_rels/.rels', data: utf8(rootRelsXml()) },
    { path: 'xl/workbook.xml', data: utf8(workbookXml()) },
    { path: 'xl/_rels/workbook.xml.rels', data: utf8(workbookRelsXml()) },
    { path: 'xl/styles.xml', data: utf8(stylesXml()) },
    { path: 'xl/worksheets/sheet1.xml', data: utf8(sheet1Xml(dataset.rows, taskLast)) },
    { path: 'xl/worksheets/sheet2.xml', data: utf8(sheet2Xml(dataset.rows)) },
    { path: 'xl/worksheets/sheet3.xml', data: utf8(sheet3Xml(dataset, trackerLast, taskLast)) },
  ];

  const modified = toDate(dataset.generatedAt) ?? new Date(0);
  return buildZip(entries, modified);
}
