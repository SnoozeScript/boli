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

import { Unzip, UnzipInflate } from "fflate";
import { parser } from "sax";

export type RecipientSheet = {
  name: string;
  hiddenRows?: number;
  rows: { number: number; cells: (string | null)[] }[];
};

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Invalid or unsupported recipient workbook");
}

// Stream only XML parts, bounding actual output even when ZIP sizes are missing or wrong.
function parts(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  check(bytes.length >= 30 && bytes.length <= 2 * 1024 * 1024);
  check(view.getUint32(0, true) === 0x04034b50 && !(view.getUint16(6, true) & 1));
  // Streaming unzip also accepts truncated archives. Require a ZIP end record.
  let end = bytes.length - 22;
  while (
    view.getUint32(end, true) !== 0x06054b50 ||
    end + 22 + view.getUint16(end + 20, true) !== bytes.length
  ) {
    check(--end >= Math.max(0, bytes.length - 22 - 65535));
  }
  const files = new Map<string, string>();
  let entries = 0;
  let remaining = 12 * 1024 * 1024;
  const zip = new Unzip((file) => {
    check(++entries <= 1024);
    if (file.name !== "xl/_rels/workbook.xml.rels" && !/^xl\/.+\.xml$/.test(file.name)) return;
    check(!files.has(file.name) && (file.originalSize ?? 0) <= remaining);
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let size = 0;
    let xml = "";
    file.ondata = (error, chunk, final) => {
      if (error) throw error;
      remaining -= chunk.length;
      check(remaining >= 0);
      size += chunk.length;
      xml += decoder.decode(chunk, { stream: !final });
      if (final) {
        check(file.originalSize === undefined || file.originalSize === size);
        files.set(file.name, xml);
      }
    };
    file.start();
  });
  zip.register(UnzipInflate);
  for (let i = 0; i < bytes.length; i += 2048)
    zip.push(bytes.subarray(i, i + 2048), i + 2048 >= bytes.length);
  return files;
}

type Attributes = Record<string, string>;
function parse(
  xml: string | undefined,
  root: string,
  open: (name: string, attrs: Attributes, parent: string | undefined) => void,
  close?: (name: string) => void,
  text?: (value: string) => void,
) {
  check(xml);
  const reader = parser(true, { strictEntities: true, maxTagDepth: 64 });
  const path: string[] = [];
  reader.ondoctype = () => check(false);
  reader.onopentag = (tag) => {
    const name = tag.name.slice(tag.name.lastIndexOf(":") + 1);
    if (!path.length) check(name === root);
    open(name, tag.attributes, path.at(-1));
    path.push(name);
  };
  reader.onclosetag = () => {
    const name = path.pop();
    if (name) close?.(name);
  };
  reader.ontext = reader.oncdata = (value) => {
    const tag = path.at(-1);
    if (tag === "v" || (tag === "t" && path.at(-2) !== "rPh")) text?.(value);
  };
  reader.write(xml).close();
}

function sharedStrings(xml?: string) {
  const values: string[] = [];
  if (!xml) return values;
  let value = "";
  parse(
    xml,
    "sst",
    (name) => {
      if (name === "si") value = "";
    },
    (name) => {
      if (name === "si") {
        check(values.length < 100_000 && value.length <= 32_767);
        values.push(value);
      }
    },
    (text) => {
      value += text;
    },
  );
  return values;
}

// Dates are often ordinary numbers with a workbook-specific format.
function dateStyles(xml?: string) {
  const styles = new Set<number>();
  if (!xml) return styles;
  const custom = new Set<number>();
  let index = 0;
  parse(xml, "styleSheet", (name, attrs, parent) => {
    const format = Number(attrs.numFmtId ?? 0);
    if (name === "numFmt") {
      const code = (attrs.formatCode ?? "").replace(/"[^"]*"|\\.|\[(?![hms]+\])[^\]]*\]/gi, "");
      if (/[ymdhs]/i.test(code)) custom.add(format);
    }
    if (name !== "xf" || parent !== "cellXfs") return;
    if (
      (format >= 14 && format <= 22) ||
      (format >= 27 && format <= 36) ||
      (format >= 45 && format <= 47) ||
      (format >= 50 && format <= 58) ||
      custom.has(format)
    )
      styles.add(index);
    index++;
  });
  return styles;
}

// Expand Excel's scientific notation without rounding fractional values into phone numbers.
function integer(raw: string) {
  const match = /^\+?(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(raw);
  if (!match || !(match[1] || match[2])) return null;
  const fraction = match[2] ?? "";
  const digits = (match[1] + fraction).replace(/^0+/, "");
  if (!digits) return "0";
  const shift = Number(match[3] ?? 0) - fraction.length;
  if (digits.length + shift > 15 || digits.length + shift < 1) return null;
  if (shift < 0) return /[1-9]/.test(digits.slice(shift)) ? null : digits.slice(0, shift);
  return digits + "0".repeat(shift);
}

function position(reference: string) {
  const match = /^([A-Z]{1,3})([1-9]\d{0,6})$/i.exec(reference);
  check(match?.[1]);
  let column = 0;
  for (const letter of match[1].toUpperCase()) column = column * 26 + letter.charCodeAt(0) - 64;
  return { column: column - 1, row: Number(match[2]) };
}

export function readRecipientWorkbook(bytes: Uint8Array): RecipientSheet[] {
  const files = parts(bytes);
  const targets = new Map<string, string>();
  parse(files.get("xl/_rels/workbook.xml.rels"), "Relationships", (name, attrs) => {
    if (name !== "Relationship" || !attrs.Type?.endsWith("/worksheet")) return;
    check(attrs.Id && attrs.Target && !targets.has(attrs.Id) && attrs.TargetMode !== "External");
    const file = attrs.Target.startsWith("/")
      ? attrs.Target.slice(1)
      : `xl/${attrs.Target.replace(/^\.\//, "")}`;
    check(/^xl\/[^:?#\\]+\.xml$/.test(file) && !file.split("/").includes(".."));
    targets.set(attrs.Id, file);
  });
  const sheets: { name: string; file: string }[] = [];
  parse(files.get("xl/workbook.xml"), "workbook", (tag, attrs, parent) => {
    if (
      tag !== "sheet" ||
      parent !== "sheets" ||
      attrs.state === "hidden" ||
      attrs.state === "veryHidden"
    )
      return;
    const id = Object.entries(attrs).find(([key]) => key.endsWith(":id"))?.[1];
    const file = id && targets.get(id);
    check(file && attrs.name && !sheets.some((s) => s.file === file || s.name === attrs.name));
    check(sheets.length < 64);
    sheets.push({ name: attrs.name, file });
  });
  check(sheets.length);
  const strings = sharedStrings(files.get("xl/sharedStrings.xml"));
  const dates = dateStyles(files.get("xl/styles.xml"));
  let rowsLeft = 10_000;
  let cellsLeft = 100_000;
  let slotsLeft = 300_000;
  let charactersLeft = 4 * 1024 * 1024;
  return sheets.map(({ name, file }) => {
    const rows: RecipientSheet["rows"] = [];
    let hiddenRows = 0;
    let hidden = false;
    let row = 0;
    let implicitRow = false;
    let column = -1;
    let cells: (string | null)[] = [];
    let cell: Attributes | undefined;
    let formula = false;
    let value = "";
    let data = false;
    function read() {
      check(cell);
      if (formula) return null;
      const raw = value.trim();
      if (!raw) return "";
      switch (cell.t) {
        case "s":
          return /^\d+$/.test(raw) ? (strings[Number(raw)] ?? null) : null;
        case "inlineStr":
        case "str":
          return value;
        case "n":
        case undefined:
          return dates.has(Number(cell.s ?? 0)) ? null : integer(raw);
        default:
          return null;
      }
    }
    parse(
      files.get(file),
      "worksheet",
      (tag, attrs, parent) => {
        if (tag === "sheetData") {
          check(!data);
          data = true;
        } else if (tag === "row") {
          check(parent === "sheetData" && --rowsLeft >= 0);
          hidden = attrs.hidden === "1" || attrs.hidden === "true";
          implicitRow = attrs.r === undefined;
          const next = Number(attrs.r ?? row + 1);
          check(Number.isInteger(next) && next > row && next <= 1_048_576);
          row = next;
          column = -1;
          cells = [];
        } else if (tag === "c") {
          check(parent === "row" && --cellsLeft >= 0);
          const ref = attrs.r ? position(attrs.r) : { column: column + 1, row };
          if (implicitRow && column === -1 && ref.row >= row && ref.row <= 1_048_576) row = ref.row;
          check(ref.row === row && ref.column > column && ref.column < 16_384);
          column = ref.column;
          cell = attrs;
          formula = false;
          value = "";
        } else if (tag === "f") {
          formula = true;
        }
      },
      (tag) => {
        if (tag === "c") {
          const result = read();
          cell = undefined;
          if (result !== null && !result.trim()) return;
          charactersLeft -= result?.length ?? 0;
          slotsLeft -= column + 1 - cells.length;
          check(charactersLeft >= 0 && slotsLeft >= 0);
          while (cells.length < column) cells.push("");
          cells.push(result);
        } else if (tag === "row" && cells.length) {
          if (hidden) hiddenRows++;
          else rows.push({ number: row, cells });
        }
      },
      (text) => {
        if (!cell) return;
        value += text;
        check(value.length <= 32_767);
      },
    );
    check(data);
    return hiddenRows ? { name, rows, hiddenRows } : { name, rows };
  });
}
