import { readRecipientWorkbook } from "./recipient-workbook";

self.onmessage = async ({ data }: MessageEvent<File>) => {
  try {
    self.postMessage(readRecipientWorkbook(new Uint8Array(await data.arrayBuffer())));
  } catch {
    self.postMessage(null);
  }
};
