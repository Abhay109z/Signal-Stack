import * as XLSX from "xlsx";
import { createRequire } from "node:module";
import { truncate } from "@/lib/config";

/** Normalise an uploaded file (csv, xlsx, pdf, txt) into plain text for analysis. */

const require = createRequire(import.meta.url);
// The package's index.js runs a debug branch when loaded outside CommonJS; the
// inner module is the actual parser and is safe to call directly.
const pdfParse: (b: Buffer) => Promise<{ text: string; numpages: number }> = require("pdf-parse/lib/pdf-parse.js");

export type UploadKind = "csv" | "xlsx" | "pdf" | "txt";

export function kindFromName(filename: string, mime: string): UploadKind | "unknown" {
  const ext = filename.toLowerCase().split(".").pop() || "";
  if (ext === "csv") return "csv";
  if (ext === "xls" || ext === "xlsx") return "xlsx";
  if (ext === "pdf") return "pdf";
  if (ext === "txt" || ext === "md" || ext === "log" || ext === "tsv") return "txt";
  if (mime.includes("csv")) return "csv";
  if (mime.includes("sheet") || mime.includes("excel")) return "xlsx";
  if (mime.includes("pdf")) return "pdf";
  if (mime.startsWith("text/")) return "txt";
  return "unknown";
}

export async function extractText(kind: UploadKind | "unknown", buffer: Buffer): Promise<string> {
  switch (kind) {
    case "csv":
    case "txt":
      return buffer.toString("utf8");
    case "xlsx": {
      const wb = XLSX.read(buffer, { type: "buffer" });
      const parts: string[] = [];
      for (const name of wb.SheetNames) {
        const csv = XLSX.utils.sheet_to_csv(wb.Sheets[name], { blankrows: false });
        parts.push(`# Sheet: ${name}\n${csv}`);
      }
      return parts.join("\n\n");
    }
    case "pdf": {
      const data = await pdfParse(buffer);
      return data.text || "";
    }
    default:
      return buffer.toString("utf8").replace(/[^\x09\x0a\x0d\x20-\x7e\u00a0-\uffff]/g, " ");
  }
}

export function summariseRows(text: string): { rows: number; header: string } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  return { rows: Math.max(0, lines.length - 1), header: truncate(lines[0] || "", 200) };
}
