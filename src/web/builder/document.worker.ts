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

const characterLimit = 24_000;
const xmlLimit = 4 * 1024 * 1024;

class DocumentError extends Error {}
const tooLong = "This document exceeds 24,000 characters. Use a shorter excerpt.";
const locked = "This document is encrypted or password protected. Choose an unprotected copy.";
const invalid = "Could not read this document. Choose a valid PDF or Word .docx file.";

function textBuffer() {
  let content = "";
  return {
    get length() {
      return content.length;
    },
    append(text: string) {
      if (content.length + text.length > characterLimit) throw new DocumentError(tooLong);
      content += text;
    },
    finish() {
      return content.trim();
    },
  };
}

async function pdfText(bytes: Uint8Array) {
  if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes("%PDF-"))
    throw new DocumentError(invalid);
  const { getDocument } = await import("unpdf/pdfjs");
  const task = getDocument({
    data: bytes,
    disableWorkerRendering: true,
    useWorkerFetch: false,
    useWasm: false,
    useSystemFonts: true,
    disableFontFace: true,
    enableXfa: false,
    maxImageSize: 0,
    verbosity: 0,
  });
  const text = textBuffer();
  try {
    const pdf = await task.promise;
    if (await pdf.getPermissions()) throw new DocumentError(locked);
    if (pdf.numPages > 100) throw new DocumentError("Choose a PDF with 100 pages or fewer.");
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const reader = page.streamTextContent().getReader();
      try {
        if (n > 1) text.append("\n");
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          for (const item of value.items) {
            if (typeof item.str !== "string") continue;
            text.append(item.str);
            if (item.hasEOL) text.append("\n");
          }
        }
      } finally {
        reader.releaseLock();
        page.cleanup();
      }
    }
    const result = text.finish();
    if (!result)
      throw new DocumentError(
        "No readable text found. For a scanned PDF, run OCR or paste the text.",
      );
    return result;
  } finally {
    await task.destroy();
  }
}

async function wordText(bytes: Uint8Array) {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0)
    throw new DocumentError(locked);
  const signature = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 30 || signature.getUint32(0, true) !== 0x04034b50)
    throw new DocumentError(invalid);
  if (signature.getUint16(6, true) & 1) throw new DocumentError(locked);
  const [{ Unzip, UnzipInflate }, { parser }] = await Promise.all([
    import("fflate"),
    import("sax"),
  ]);
  const text = textBuffer();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const xml = parser(true, { xmlns: true, strictEntities: true, maxTagDepth: 128 });
  const stack: string[] = [];
  let body = false;
  let paragraph = false;
  let finished = false;
  let size = 0;
  let found = false;
  xml.ondoctype = () => {
    throw new DocumentError(invalid);
  };
  xml.onopentag = ({ uri, local }) => {
    const word =
      uri === "http://schemas.openxmlformats.org/wordprocessingml/2006/main" ||
      uri === "http://purl.oclc.org/ooxml/wordprocessingml/main";
    const element = word ? local : "";
    stack.push(element);
    if (stack.length === 1 && element !== "document") throw new DocumentError(invalid);
    if (stack.length === 2 && element === "body") body = true;
    if (!body) return;
    if (element === "p") paragraph = true;
    if (element === "tab") text.append("\t");
    if (element === "br" || element === "cr") text.append("\n");
  };
  xml.onclosetag = () => {
    if (stack.pop() === "body") body = false;
  };
  xml.ontext = xml.oncdata = (value) => {
    if (!body || stack.at(-1) !== "t" || stack.includes("del")) return;
    if (paragraph) {
      paragraph = false;
      if (text.length) text.append("\n");
    }
    text.append(value);
  };
  let entries = 0;
  let contentTypes = false;
  const complex = "This Word file is too complex. Save a shorter copy or paste the text.";
  const zip = new Unzip((file) => {
    if (++entries > 2048) throw new DocumentError(complex);
    if (file.name === "[Content_Types].xml") contentTypes = true;
    if (file.name !== "word/document.xml") return;
    if (found) throw new DocumentError(invalid);
    found = true;
    if ((file.originalSize ?? 0) > xmlLimit) throw new DocumentError(complex);
    file.ondata = (error, chunk, final) => {
      if (error) throw error;
      size += chunk.length;
      if (size > xmlLimit) throw new DocumentError(complex);
      xml.write(decoder.decode(chunk, { stream: !final }));
      if (final) {
        if (file.originalSize !== undefined && file.originalSize !== size)
          throw new DocumentError(invalid);
        xml.close();
        finished = true;
      }
    };
    file.start();
  });
  zip.register(UnzipInflate);
  // Bound decompression per push even if the declared size is wrong.
  const stride = 2048;
  for (let start = 0; start < bytes.length; start += stride)
    zip.push(bytes.subarray(start, start + stride), start + stride >= bytes.length);
  if (!finished || !contentTypes || stack.length) throw new DocumentError(invalid);
  const result = text.finish();
  if (!result)
    throw new DocumentError(
      "No readable text found in the Word document body. Paste the text instead.",
    );
  return result;
}

// Isolated from the document and terminated by the caller on success, error or timeout.
self.onmessage = async ({
  data,
}: MessageEvent<{ extension: "pdf" | "docx"; bytes: Uint8Array }>) => {
  try {
    const text = await (data.extension === "pdf" ? pdfText(data.bytes) : wordText(data.bytes));
    self.postMessage({ kind: "document", text });
  } catch (error) {
    const message =
      error instanceof DocumentError
        ? error.message
        : error instanceof Error && error.name === "PasswordException"
          ? locked
          : invalid;
    self.postMessage({ kind: "document", error: message });
  }
};
