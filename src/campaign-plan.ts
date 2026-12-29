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

import { decimalDigits } from "./language";
export const recipientLimit = 1000;
export const importLimit = 256 * 1024;
export const zones = { "Asia/Kolkata": "IST", UTC: "UTC" };
export type Zone = keyof typeof zones;
export const internationalNumber = /^\+[1-9]\d{7,14}$/;
export const attemptsPerSecond = 1;

export function windowMinutes(count: number) {
  return Math.max(2, Math.ceil(count / (attemptsPerSecond * 60)));
}

// Reserve time for dialing the list, with five minutes of slack for a slow
// start. A campaign cannot cross midnight in either its own zone or IST.
export function dialingEnd(from: string, zone: Zone, count: number, closeIST = "24:00") {
  if (!from) return "";
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const start = minutes(from);
  const ist = (start + (zone === "UTC" ? 330 : 0)) % 1440;
  const available = Math.min(1439 - start, minutes(closeIST) - ist);
  const end = start + Math.max(0, Math.min(available, windowMinutes(count) + 5));
  return `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
}

export function callingWindow({
  date,
  from,
  to,
  timezone,
}: {
  date: string;
  from: string;
  to: string;
  timezone: Zone;
}) {
  const offset = timezone === "UTC" ? "Z" : "+05:30";
  return {
    start: new Date(`${date}T${from}:00${offset}`),
    end: new Date(`${date}T${to}:00${offset}`),
  };
}

export function windowError(start: Date, end: Date, count: number) {
  if (!(start.getTime() > Date.now())) return "Choose a future start time.";
  if (start.getTime() - Date.now() < 120_000)
    return "Start at least two minutes from now to allow time for Sarvam to import the list.";
  const minutes = windowMinutes(count);
  if (!(end.getTime() - start.getTime() >= minutes * 60000))
    return `Allow at least ${minutes} minutes on the same day for this list.`;
}

// Read a single CSV record. Reject malformed or multiline fields rather than guessing a column.
function columns(line: string, separator: string) {
  const cells: string[] = [];
  let value = "";
  let quoted = false;
  let closed = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        value += '"';
        i++;
      } else if (quoted) {
        quoted = false;
        closed = true;
      } else if (closed || value.trim()) return;
      else quoted = true;
    } else if (!quoted && char === separator) {
      cells.push(value.trim());
      value = "";
      closed = false;
    } else if (closed && char?.trim()) return;
    else value += char;
  }
  if (!quoted) return [...cells, value.trim()];
}

export function isPhoneHeader(value: string | null) {
  return /^(?:userphone|phone|mobile)(?:number)?$/.test(
    (value ?? "").trim().toLowerCase().replace(/[ _-]/g, ""),
  );
}

// A spreadsheet cell is one destination. Keep the original row number for
// corrections and never reinterpret a cell's contents as delimited input.
type PhoneCell = { row: number; value: string | null | undefined };
export function parsePhoneCells(cells: PhoneCell[], error = "") {
  const phones = new Set<string>();
  const invalid: number[] = [];
  let duplicates = 0;
  let local = 0;
  for (const { row, value } of cells) {
    const digits = decimalDigits(value?.trim() ?? "").replace(/[ ()-]/g, "");
    const indianMobile = /^[6-9]\d{9}$/.test(digits);
    const phone = indianMobile ? `+91${digits}` : digits;
    if (!internationalNumber.test(phone)) {
      if (invalid.at(-1) !== row) invalid.push(row);
    } else if (phones.has(phone)) duplicates++;
    else {
      phones.add(phone);
      if (indianMobile) local++;
    }
  }
  if (invalid.length)
    error = `Check row${invalid.length === 1 ? "" : "s"} ${invalid.slice(0, 5).join(", ")}${invalid.length > 5 ? "…" : ""}. Use a phone column for lists with other data.`;
  if (phones.size > recipientLimit) error = "Split this list into groups of up to 1,000 numbers.";
  return { phones: Array.from(phones), duplicates, local, error };
}

export function parseRecipients(input: string, file = false) {
  const numbers: PhoneCell[] = [];
  let header: { index: number; width: number } | undefined;
  let separator = "";
  let error = "";
  if (input.length > importLimit) error = "Choose a smaller list (up to 256 KB).";
  else {
    for (const [index, line] of input.split(/\r\n?|\n/).entries()) {
      if (!line.trim()) continue;
      if (!separator) {
        separator = line.includes("\t") ? "\t" : line.includes(";") ? ";" : ",";
        const first = columns(line, separator);
        const matches = first?.flatMap((cell, i) => (isPhoneHeader(cell) ? [i] : []));
        if (first && matches && matches[0] !== undefined) {
          if (matches.length !== 1) {
            error = "Use just one phone column.";
            break;
          }
          header = { index: matches[0], width: first.length };
          continue;
        }
      }
      const cells = columns(line, separator);
      if (file && !header && cells && cells.length > 1) {
        error = "Include a phone column header in a multi-column file.";
        break;
      }
      if (!cells || (header && cells.length !== header.width)) {
        numbers.push({ row: index + 1, value: null });
        continue;
      }
      const values = header
        ? [cells[header.index]]
        : cells.flatMap((cell) => cell.split(/\s+(?=\+)/));
      for (const value of values) numbers.push({ row: index + 1, value });
    }
  }
  return parsePhoneCells(numbers, error);
}
