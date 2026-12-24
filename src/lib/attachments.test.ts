// Attachment preparation: text rides as text under its name, an image as a data URL, a PDF as a
// file part, and anything oversized or of another kind is refused.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_ATTACHMENT_BYTES, prepareAttachment } from './attachments.ts';
import type { AttachmentLike } from './attachments.ts';

function fakeFile(partial: Partial<AttachmentLike>): AttachmentLike {
  return {
    name: 'notes.txt',
    type: 'text/plain',
    size: 5,
    text: async () => 'hello',
    arrayBuffer: async () => new TextEncoder().encode('hello').buffer,
    ...partial,
  };
}

test('a text file rides as its text under its name', async () => {
  const prepared = await prepareAttachment(fakeFile({}));
  assert.deepEqual(prepared, {
    name: 'notes.txt',
    part: { type: 'text', text: 'Attached file notes.txt:\nhello' },
  });
});

test('an image rides as a data URL', async () => {
  const prepared = await prepareAttachment(fakeFile({
    name: 'cover.png',
    type: 'image/png',
    arrayBuffer: async () => Uint8Array.from([137, 80, 78, 71]).buffer,
  }));
  assert.equal(prepared.part.type, 'image');
  assert.equal(prepared.part.type === 'image' ? prepared.part.image : '', 'data:image/png;base64,iVBORw==');
});

test('a PDF rides as a file part, and oversized or foreign kinds are refused', async () => {
  const pdf = await prepareAttachment(fakeFile({ name: 'scan.pdf', type: 'application/pdf' }));
  assert.equal(pdf.part.type, 'file');
  await assert.rejects(
    prepareAttachment(fakeFile({ size: MAX_ATTACHMENT_BYTES + 1 })),
    /over the 5 MB attachment limit/,
  );
  await assert.rejects(
    prepareAttachment(fakeFile({ name: 'archive.zip', type: 'application/zip' })),
    /images, PDFs and text files/,
  );
});
