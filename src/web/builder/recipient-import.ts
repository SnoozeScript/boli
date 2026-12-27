/*
 * Boli is a platform for creating and running multilingual phone surveys.
 * Copyright (C) 2026 SnoozeScript
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import { importLimit, isPhoneHeader, parsePhoneCells, parseRecipients } from "../../campaign-plan";
import type { RecipientSheet } from "./recipient-workbook";

type WorkbookSource = {
  file: string;
  sheets: RecipientSheet[];
  sheet: number;
  column: number;
  header: boolean;
  columns: { value: number; label: string }[];
};
export type RecipientSource = { text: string; file?: string } | WorkbookSource;

function columnLetter(index: number) {
  let label = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    label = String.fromCharCode(65 + ((n - 1) % 26)) + label;
  return label;
}

export function selectSheet(file: string, sheets: RecipientSheet[], sheet: number): WorkbookSource {
  const rows = sheets[sheet]?.rows ?? [];
  const first = rows[0]?.cells ?? [];
  const matches = first.flatMap((cell, i) => (isPhoneHeader(cell) ? [i] : []));
  const used = new Set<number>();
  for (const row of rows) {
    row.cells.forEach((cell, i) => {
      if (cell === null || cell.trim()) used.add(i);
    });
  }
  const columns = [...used]
    .sort((a, b) => a - b)
    .map((value) => {
      const sample = first[value]?.trim().slice(0, 60);
      const letter = columnLetter(value);
      return { value, label: sample ? `${letter} · ${sample}` : letter };
    });
  // Never guess between columns. A headerless single column includes its first value.
  const column = matches.length === 1 ? matches[0] : columns.length === 1 ? columns[0]?.value : -1;
  return { file, sheets, sheet, columns, column: column ?? -1, header: matches.length > 0 };
}

export function recipients(source: RecipientSource) {
  if ("text" in source) return parseRecipients(source.text, !!source.file);
  const rows = source.sheets[source.sheet]?.rows ?? [];
  if (source.column < 0 || !rows.length) return parsePhoneCells([]);
  return parsePhoneCells(
    rows.slice(source.header ? 1 : 0).map((row) => ({
      row: row.number,
      value: row.cells[source.column],
    })),
  );
}

const unreadable =
  "Could not read this workbook. Save it as an unprotected .xlsx file or export a CSV.";

async function readSheets(file: File) {
  const worker = new Worker(new URL("./recipient.worker.ts", import.meta.url), { type: "module" });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<RecipientSheet[]>((resolve, reject) => {
      const fail = () => reject(new Error(unreadable));
      timer = setTimeout(fail, 15_000);
      worker.onerror = worker.onmessageerror = fail;
      worker.onmessage = ({ data }) => {
        if (Array.isArray(data)) resolve(data);
        else fail();
      };
      worker.postMessage(file);
    });
  } finally {
    clearTimeout(timer);
    worker.terminate();
  }
}

export async function importRecipients(input: File): Promise<RecipientSource> {
  if (!input.size) throw new Error("The selected file is empty.");
  if (/\.xlsx$/i.test(input.name)) {
    if (input.size > 2 * 1024 * 1024) throw new Error("Choose an .xlsx file up to 2 MB.");
    const sheets = await readSheets(input);
    if (!sheets.length) throw new Error("No phone numbers found.");
    return selectSheet(input.name, sheets, 0);
  }
  if (!/\.(csv|txt|tsv)$/i.test(input.name))
    throw new Error("Choose an Excel, CSV, TSV or text file.");
  if (input.size > importLimit) throw new Error("Choose a list up to 256 KB.");
  const text = await input.text();
  if (!text.trim()) throw new Error("The selected file is empty.");
  return { file: input.name, text };
}
