import { expect, test } from "bun:test";
import { strToU8, zipSync } from "fflate";
import { extractDocument } from "../src/web/builder/document";

// Plain Helvetica pages, with an actual cross-reference table.
function pdf(...pages: string[]) {
  const bodies = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (const text of pages) {
    const stream = text
      ? `BT /F1 12 Tf 32 700 Td 18 TL (${text.split("\n").join(") Tj T* (")}) Tj ET`
      : "";
    bodies.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${bodies.length + 2} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
  }
  let data = "%PDF-1.4\n";
  const offsets = ["0000000000 65535 f "];
  for (const [index, body] of bodies.entries()) {
    offsets.push(`${String(data.length).padStart(10, "0")} 00000 n `);
    data += `${index + 1} 0 obj\n${body}\nendobj\n`;
  }
  data += `xref\n0 ${offsets.length}\n${offsets.join("\n")}\ntrailer\n<< /Root 1 0 R /Size ${offsets.length} >>\nstartxref\n${data.length}\n%%EOF\n`;
  return new File([data], "Survey.PDF", { type: "application/pdf" });
}

function docx(body: string, prolog = "") {
  const bytes = zipSync({
    "[Content_Types].xml": strToU8(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ),
    "_rels/.rels": strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    ),
    "word/document.xml": strToU8(
      `${prolog}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
    ),
    "word/comments.xml": strToU8("private comments"),
  });
  return new File([bytes], "questions.docx");
}

test("extracts embedded PDF text in page order", async () => {
  expect(await extractDocument(pdf("First question?", "Second question?"))).toBe(
    "First question?\nSecond question?",
  );
});

test("rejects image-only PDFs, too many pages and oversized text without truncating", async () => {
  await expect(extractDocument(pdf(""))).rejects.toThrow("OCR");
  await expect(extractDocument(pdf(...Array(101).fill("Question?")))).rejects.toThrow("100 pages");
  const page = Array(36).fill("A".repeat(50)).join("\n");
  await expect(extractDocument(pdf(...Array(14).fill(page)))).rejects.toThrow("24,000");
});

test("extracts Word paragraphs and table text with Unicode, split runs, tabs and line breaks", async () => {
  const file = docx(
    "<w:p><w:r><w:t>Area &amp; </w:t></w:r><w:r><w:t>town</w:t><w:tab/><w:t>नमस्ते</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>One</w:t><w:br/><w:t>Two</w:t></w:r></w:p></w:tc></w:tr></w:tbl>",
  );
  expect(await extractDocument(file)).toBe("Area & town\tनमस्ते\nOne\nTwo");
});

test("checks compressed and extracted document limits", async () => {
  const field = (text: string) => docx(`<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`);
  expect((await extractDocument(field("a".repeat(24000)))).length).toBe(24000);
  await expect(extractDocument(field("a".repeat(24001)))).rejects.toThrow("24,000");
  await expect(extractDocument(field("a".repeat(4 * 1024 * 1024)))).rejects.toThrow("too complex");
  const large = new File([new Uint8Array(10 * 1024 * 1024 + 1)], "big.pdf");
  await expect(extractDocument(large)).rejects.toThrow("10 MiB");
});

test("rejects empty, malformed, encrypted and unsupported documents", async () => {
  await expect(extractDocument(new File([], "empty.pdf"))).rejects.toThrow("empty");
  await expect(extractDocument(new File(["x"], "old.doc"))).rejects.toThrow(".docx");
  await expect(extractDocument(new File(["%PDF-corrupt"], "broken.pdf"))).rejects.toThrow(
    "valid PDF",
  );
  await expect(
    extractDocument(new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])], "locked.docx")),
  ).rejects.toThrow("encrypted");
  await expect(extractDocument(docx("<w:p>"))).rejects.toThrow("valid PDF");
  await expect(extractDocument(docx("<w:p/>"))).rejects.toThrow("No readable text");
  await expect(extractDocument(docx("<w:p/>", "<!DOCTYPE body>"))).rejects.toThrow("valid PDF");
});
