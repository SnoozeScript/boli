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

import { expect, test } from "bun:test";
import { strToU8, zipSync } from "fflate";
import { readRecipientWorkbook } from "../src/web/builder/recipient-workbook";

const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";

test("the downloadable template offers one header row, without any sample recipients", async () => {
  const template = Bun.file(new URL("../src/web/builder/boli-recipients.xlsx", import.meta.url));
  expect(readRecipientWorkbook(await template.bytes())).toEqual([
    { name: "Recipients", rows: [{ number: 1, cells: ["Phone", "Name (optional)"] }] },
  ]);
});

function sheet(rows: string) {
  return strToU8(`<worksheet xmlns="${main}"><sheetData>${rows}</sheetData></worksheet>`);
}

function workbook(rows: string, extra: Record<string, Uint8Array> = {}) {
  return zipSync({
    "xl/workbook.xml": strToU8(`<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>
      <sheet name="First &amp; last" sheetId="4" r:id="rId2"/>
      <sheet name="Notes" state="hidden" sheetId="5" r:id="rId3"/>
      <sheet name="Internal" state="veryHidden" sheetId="6" r:id="rId4"/>
      <sheet name="अन्य" sheetId="1" r:id="rId1"/>
    </sheets></workbook>`),
    "xl/_rels/workbook.xml.rels":
      strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="${rel}/worksheet" Target="/xl/worksheets/sheet1.xml"/>
      <Relationship Id="rId2" Type="${rel}/worksheet" Target="worksheets/contacts.xml"/>
      <Relationship Id="rId3" Type="${rel}/worksheet" Target="worksheets/notes.xml"/>
      <Relationship Id="rId4" Type="${rel}/worksheet" Target="worksheets/internal.xml"/>
    </Relationships>`),
    "xl/worksheets/sheet1.xml": sheet('<row><c t="str"><v>Other</v></c></row>'),
    "xl/worksheets/contacts.xml": sheet(rows),
    "xl/worksheets/notes.xml": sheet('<row><c t="str"><v>Private</v></c></row>'),
    ...extra,
  });
}

test("resolves visible sheets in workbook order and preserves sparse rows, cell positions and text", () => {
  const bytes = workbook(
    `<row r="3"><c r="A3" t="s"><v>0</v></c><c r="C3" t="s"><v>1</v></c></row>
    <row><c t="s"/><c t="inlineStr"><is><t>  </t></is></c></row>
    <row><c r="C8" t="inlineStr"><is><r><t>+91 </t></r><r><t>०१२३</t></r></is></c></row>
    <row r="9"><c t="str"><v>No phone</v></c></row>
    <row r="1048576"><c r="AA1048576" t="s"><v>2</v></c></row>`,
    {
      "xl/sharedStrings.xml": strToU8(`<sst xmlns="${main}">
       <si><t>Name</t></si><si><r><t>Phone</t></r><r><t> number</t></r><rPh><t>ignore</t></rPh></si>
       <si><t>00123</t></si></sst>`),
    },
  );
  expect(readRecipientWorkbook(bytes)).toEqual([
    {
      name: "First & last",
      rows: [
        { number: 3, cells: ["Name", "", "Phone number"] },
        { number: 8, cells: ["", "", "+91 ०१२३"] },
        { number: 9, cells: ["No phone"] },
        { number: 1048576, cells: [...Array(26).fill(""), "00123"] },
      ],
    },
    { name: "अन्य", rows: [{ number: 1, cells: ["Other"] }] },
  ]);
});

test("excludes hidden recipients, counting only hidden rows that have data", () => {
  const bytes = workbook(`
    <row hidden="1"><c><v>9123456789</v></c></row>
    <row hidden="true"><c t="str"><v>+911234567890</v></c></row>
    <row hidden="1"><c/></row>
    <row hidden="0"><c><v>8123456789</v></c></row>
    <row hidden="false"><c><v>7123456789</v></c></row>`);
  expect(readRecipientWorkbook(bytes)[0]).toEqual({
    name: "First & last",
    hiddenRows: 2,
    rows: [
      { number: 4, cells: ["8123456789"] },
      { number: 5, cells: ["7123456789"] },
    ],
  });
});

test("expands only exact numeric integers, without floating-point rounding", () => {
  const input = [
    "9.123456789E+9",
    "912345678900e-2",
    "9123456789.0",
    "9123456789.0000001",
    "-9123456789",
    "1e1000",
    "9999999999999999",
  ];
  const bytes = workbook(`<row>${input.map((n) => `<c t="n"><v>${n}</v></c>`).join("")}</row>`);
  expect(readRecipientWorkbook(bytes)[0]?.rows).toEqual([
    { number: 1, cells: ["9123456789", "9123456789", "9123456789", null, null, null, null] },
  ]);
});

test("keeps formulas, dates, errors and unknown string references as explicitly unusable cells", () => {
  const bytes = workbook(
    `<row><c><f>123</f><v>9123456789</v></c></row>
    <row><c t="str"><f/><v>+919123456789</v></c><c t="d"><v>2025-01-01</v></c>
    <c t="b"><v>1</v></c><c t="e"><v>#REF!</v></c><c t="s"><v>42</v></c></row>
    <row><c s="1"><v>123</v></c><c s="2"><v>123</v></c><c s="3"><v>9123456789</v></c></row>`,
    {
      "xl/styles.xml": strToU8(`<styleSheet xmlns="${main}">
      <numFmts><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/><numFmt numFmtId="165" formatCode="&quot;Mobile&quot; 0000000000"/></numFmts>
      <cellStyleXfs><xf numFmtId="0"/></cellStyleXfs>
      <cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>`),
    },
  );
  expect(readRecipientWorkbook(bytes)[0]?.rows).toEqual([
    { number: 1, cells: [null] },
    { number: 2, cells: [null, null, null, null, null] },
    { number: 3, cells: [null, null, "9123456789"] },
  ]);
});

test("rejects unreadable, ambiguous and external workbooks instead of returning partial rows", () => {
  for (const bytes of [
    strToU8("not an XLSX"),
    workbook("").slice(0, -10),
    workbook('<row r="4"><c r="A2"><v>123</v></c></row>'),
    workbook('<row><c r="A1"/><c r="A1"/></row>'),
    workbook("<row>"),
    workbook("", {
      "xl/worksheets/contacts.xml": strToU8(
        "<!DOCTYPE worksheet><worksheet><sheetData/></worksheet>",
      ),
    }),
    workbook("", {
      "xl/_rels/workbook.xml.rels": strToU8(
        `<Relationships><Relationship Id="rId2" Type="${rel}/worksheet" TargetMode="External" Target="https://example.com/contacts.xml"/></Relationships>`,
      ),
    }),
  ])
    expect(() => readRecipientWorkbook(bytes)).toThrow();
});

test("bounds expanded XML and row count, including worksheets with very sparse cells", () => {
  for (const bytes of [
    workbook("", { "xl/extra.xml": new Uint8Array(12 * 1024 * 1024) }),
    workbook("<row/>".repeat(10_001)),
    workbook(
      Array.from({ length: 20 }, (_, i) => `<row><c r="XFD${i + 1}"><v>1</v></c></row>`).join(""),
    ),
  ])
    expect(() => readRecipientWorkbook(bytes)).toThrow();
});
