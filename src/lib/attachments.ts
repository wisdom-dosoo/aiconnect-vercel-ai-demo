// Attachments a visitor adds to a question, prepared as model content parts: an image as a data
// URL, a PDF as a file part, and a text file as its text under its name. Anything over the size
// limit, or of another kind, is refused with a plain reason the page shows as it is.

export interface AttachmentLike {
  name: string;
  type: string;
  size: number;
  text: () => Promise<string>;
  arrayBuffer: () => Promise<ArrayBuffer>;
}

export type AttachmentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; image: string }
  | { type: 'file'; data: Uint8Array; mediaType: string };

export interface PreparedAttachment {
  name: string;
  part: AttachmentPart;
}

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const MAX_TEXT_CHARS = 20_000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

export async function prepareAttachment(file: AttachmentLike): Promise<PreparedAttachment> {
  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new Error(`${file.name} is over the 5 MB attachment limit.`);
  }
  if (file.type.startsWith('image/')) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    return {
      name: file.name,
      part: { type: 'image', image: `data:${file.type};base64,${bytesToBase64(bytes)}` },
    };
  }
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    return {
      name: file.name,
      part: {
        type: 'file',
        data: new Uint8Array(await file.arrayBuffer()),
        mediaType: 'application/pdf',
      },
    };
  }
  if (file.type.startsWith('text/') || /\.(md|txt)$/i.test(file.name)) {
    const text = await file.text();
    return {
      name: file.name,
      part: { type: 'text', text: `Attached file ${file.name}:\n${text.slice(0, MAX_TEXT_CHARS)}` },
    };
  }
  throw new Error(`${file.name}: images, PDFs and text files can be attached.`);
}
