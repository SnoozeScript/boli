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

const fileLimit = 10 * 1024 * 1024;
const unavailable = "Could not load the document reader. Paste the text instead.";

export async function extractDocument(file: File): Promise<string> {
  const extension = /\.(pdf|docx)$/i.exec(file.name)?.[1]?.toLowerCase();
  if (!extension) throw new Error("Choose a .pdf or .docx document.");
  if (!file.size) throw new Error("This document is empty.");
  if (file.size > fileLimit) throw new Error("Choose a document up to 10 MiB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let worker: Worker;
  try {
    worker = new Worker(new URL("./document.worker.ts", import.meta.url), { type: "module" });
  } catch {
    throw new Error(unavailable);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error("This document took too long to read. Try a shorter excerpt.")),
        15_000,
      );
      worker.onerror = worker.onmessageerror = () => reject(new Error(unavailable));
      worker.onmessage = ({ data }) => {
        // PDF.js also sends an internal ready event from a browser worker.
        if (data?.kind !== "document") return;
        if (typeof data.text === "string") resolve(data.text);
        else reject(new Error(data.error));
      };
      worker.postMessage({ extension, bytes }, [bytes.buffer]);
    });
  } finally {
    clearTimeout(timer);
    worker.terminate();
  }
}
