import moduleUrl from "../../../vendor/sheetjs/xlsx-0.20.3.min.mjs?url";
import type { ParsedOdsWorkbook } from "./extendedDocumentPreview";
import { isSignedNumberDisplay } from "./office/sheet-cells";
import { PreviewError } from "./previewFailure";

interface Cell {
  readonly t: string;
  readonly v?: string | number | boolean;
  readonly w?: string;
}

interface SheetJsWorkbook {
  SheetNames: string[];
  Sheets: Record<
    string,
    {
      "!ref"?: string;
      "!fullref"?: string;
      "!data"?: (Cell | undefined)[][];
    }
  >;
  Workbook?: { Sheets?: { Hidden?: number }[] };
}

interface SheetJs {
  read(
    bytes: ArrayBuffer,
    options: {
      type: "array";
      dense: boolean;
      sheetRows: number;
      cellFormula: boolean;
      cellHTML: boolean;
      password?: string;
    },
  ): SheetJsWorkbook;
  utils: { decode_range(ref: string): { e: { r: number; c: number } } };
}

const rowLimit = 500;
const columnLimit = 50;

export async function readLegacyWorkbook(
  bytes: ArrayBuffer,
  password?: string,
): Promise<ParsedOdsWorkbook> {
  if (bytes.byteLength > 50 * 1024 * 1024)
    throw new PreviewError({ code: "document-too-large", sizeBytes: bytes.byteLength });
  // The bundled SheetJS distribution loads only in the document worker when a legacy workbook opens.
  const { XLSX }: { XLSX: SheetJs } = await import(/* @vite-ignore */ moduleUrl);
  let book: SheetJsWorkbook;
  try {
    book = XLSX.read(bytes, {
      type: "array",
      dense: true,
      sheetRows: rowLimit,
      cellFormula: false,
      cellHTML: false,
      ...(password ? { password } : {}),
    });
  } catch (error) {
    if (error instanceof Error && /password/i.test(error.message))
      throw new PreviewError({ code: password ? "password-incorrect" : "password-required" });
    throw error;
  }
  const names = book.SheetNames.filter((_, index) => !book.Workbook?.Sheets?.[index]?.Hidden);
  if (!names.length || names.length > 100) throw new PreviewError({ code: "ods-sheet-count" });
  let totalText = 0;
  return {
    type: "ods",
    sheets: names.map((name) => {
      const sheet = book.Sheets[name];
      const ref = sheet?.["!fullref"] ?? sheet?.["!ref"];
      const end = ref ? XLSX.utils.decode_range(ref).e : { r: -1, c: -1 };
      const rowCount = Math.min(rowLimit, end.r + 1);
      const columns = Math.min(columnLimit, end.c + 1);
      const rows: string[][] = [];
      const signedNumberColumns: Record<number, number[]> = {};
      for (let r = 0; r < rowCount; r++) {
        const values = sheet?.["!data"]?.[r] ?? [];
        const row: string[] = [];
        for (let c = 0; c < Math.min(columns, values.length); c++) {
          const cell = values[c];
          const display = cell?.w ?? String(cell?.v ?? "");
          totalText += display.length;
          if (totalText > 8 * 1024 * 1024) throw new PreviewError({ code: "ods-too-much-text" });
          if (cell?.t === "n" && isSignedNumberDisplay(display))
            (signedNumberColumns[r] ??= []).push(c);
          row.push(display);
        }
        rows.push(row);
      }
      return {
        name,
        rows,
        rowCount,
        columns,
        signedNumberColumns,
        rowIndexes: undefined,
        columnIndexes: undefined,
        truncated: end.r >= rowLimit || end.c >= columnLimit,
      };
    }),
  };
}
