import * as XLSX from "xlsx";

// Spreadsheet primitives for an .xlsx download: typed cells, a sheet whose
// columns fit their content, and a workbook whose header rows are frozen. They
// sit beside the CSV helper (csv.ts) because nothing here knows what a file is
// about; the caller, such as the survey export in entities/org, decides what
// goes in each cell.

const WIDTH_MIN = 8;
const WIDTH_CAP = 60;
export const DATE_TIME_FORMAT = "yyyy-mm-dd hh:mm";
export const DATE_FORMAT = "yyyy-mm-dd";
export const SHARE_FORMAT = "0%";

export type Cell = XLSX.CellObject;

/**
 * A text cell. Written as a string cell, which Excel shows as text and never
 * evaluates, so an answer that starts with "=", "+", "-" or "@" stays the words
 * its writer typed. That is the xlsx form of the CSV helper's defence (csvCell
 * in csv.ts beside this file), and it is not shared with it on purpose: there
 * the tab is needed because a CSV has no cell types; here the type is the
 * defence, and the text is left exact.
 */
export const text = (v: string): Cell => ({ t: "s", v });

/** Days since Excel's epoch for a wall-clock date and time, which is what a date cell holds. */
export function excelSerial(date: string, time = "00:00"): number {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return (Date.UTC(y, m - 1, d, hh, mm) - Date.UTC(1899, 11, 30)) / 86_400_000;
}

export const num = (v: number): Cell => ({ t: "n", v });

/** How wide a cell reads, in characters, for sizing its column. */
function cellWidth(cell: Cell | null): number {
  if (!cell) return 0;
  if (cell.z === DATE_TIME_FORMAT) return DATE_TIME_FORMAT.length;
  if (cell.z === DATE_FORMAT) return DATE_FORMAT.length;
  if (cell.z === SHARE_FORMAT) return "100%".length;
  return Math.max(...String(cell.v ?? "").split("\n").map((line) => line.length));
}

/** A sheet from rows of cells, with each column sized to its widest cell within the cap. */
export function sheetOf(grid: readonly (Cell | null)[][]): XLSX.WorkSheet {
  const sheet: XLSX.WorkSheet = {};
  const width = Math.max(...grid.map((r) => r.length));
  grid.forEach((row, r) =>
    row.forEach((cell, c) => {
      if (cell && !(cell.t === "s" && cell.v === "")) sheet[XLSX.utils.encode_cell({ r, c })] = cell;
    }),
  );
  sheet["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: grid.length - 1, c: width - 1 } });
  sheet["!cols"] = Array.from({ length: width }, (_, c) => ({
    wch: Math.min(WIDTH_CAP, Math.max(WIDTH_MIN, ...grid.map((row) => cellWidth(row[c] ?? null) + 2))),
  }));
  return sheet;
}

/** The workbook's bytes, each sheet's header row frozen. */
export function workbookBytes(sheets: readonly { name: string; sheet: XLSX.WorkSheet }[]): Uint8Array<ArrayBuffer> {
  const book = XLSX.utils.book_new();
  for (const { name, sheet } of sheets) XLSX.utils.book_append_sheet(book, sheet, name);
  const written = new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx", bookSST: true, compression: true }) as ArrayBuffer);
  return freezeHeaderRows(written);
}

/**
 * The same workbook with the first row of every sheet frozen. The spreadsheet
 * library's community build writes no panes, so the sheet views are set in the
 * written package directly: a pane split below row 1, which is what Excel's
 * own Freeze Top Row writes.
 */
function freezeHeaderRows(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const zip = XLSX.CFB.read(bytes, { type: "array" });
  const paths = (zip.FullPaths as string[]).filter((p) => /xl\/worksheets\/sheet\d+\.xml$/.test(p));
  for (const path of paths) {
    const entry = XLSX.CFB.find(zip, path);
    const xml = new TextDecoder().decode(Uint8Array.from(entry.content as ArrayLike<number>));
    const frozen = xml.replace(
      /<sheetView ([^>]*?)\/>/,
      '<sheetView $1><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/></sheetView>',
    );
    if (frozen === xml) throw new Error(`[kernel/ui/dash/xlsx] no sheet view to freeze in ${path}`);
    XLSX.CFB.utils.cfb_del(zip, path);
    XLSX.CFB.utils.cfb_add(zip, path, new TextEncoder().encode(frozen));
  }
  return new Uint8Array(XLSX.CFB.write(zip, { fileType: "zip", type: "array", compression: true }) as ArrayLike<number>);
}
