import assert from "node:assert/strict";
import test from "node:test";

import {
  buildClientUploadInsert,
  buildClientUploadStoragePath,
  validateClientUploadFile,
} from "../../src/lib/client/uploads.ts";

test("validateClientUploadFile accepts MVP document and image types up to 25 MB", () => {
  assert.deepEqual(
    validateClientUploadFile({
      name: " floor plan.pdf ",
      size: 25 * 1024 * 1024,
      type: "application/pdf",
    }),
    {
      fileName: "floor plan.pdf",
      fileMimeType: "application/pdf",
      fileSizeBytes: 26214400,
    },
  );

  assert.equal(
    validateClientUploadFile({
      name: "photo.HEIC",
      size: 1024,
      type: "image/heic",
    }).fileMimeType,
    "image/heic",
  );
});

test("validateClientUploadFile rejects blank files, large files, and unsupported types", () => {
  assert.throws(
    () => validateClientUploadFile({ name: "", size: 100, type: "application/pdf" }),
    /file name/i,
  );
  assert.throws(
    () => validateClientUploadFile({ name: "empty.pdf", size: 0, type: "application/pdf" }),
    /empty/i,
  );
  assert.throws(
    () =>
      validateClientUploadFile({
        name: "too-large.pdf",
        size: 25 * 1024 * 1024 + 1,
        type: "application/pdf",
      }),
    /25 MB/i,
  );
  assert.throws(
    () => validateClientUploadFile({ name: "notes.txt", size: 100, type: "text/plain" }),
    /unsupported/i,
  );
});

test("buildClientUploadStoragePath creates an event-scoped sanitized path", () => {
  assert.equal(
    buildClientUploadStoragePath({
      eventId: " event-1 ",
      fileName: " Floor Plan Final.pdf ",
      uploadId: "upload-1",
    }),
    "events/event-1/client/upload-1-floor-plan-final.pdf",
  );
});

test("buildClientUploadInsert records private storage metadata for coordinator review", () => {
  const insert = buildClientUploadInsert({
    eventId: "event-1",
    fileName: "floor plan.pdf",
    fileMimeType: "application/pdf",
    fileSizeBytes: 2048,
    storageBucket: "event-uploads",
    storagePath: "events/event-1/client/upload-1-floor-plan.pdf",
  });

  assert.deepEqual(insert, {
    event_id: "event-1",
    file_name: "floor plan.pdf",
    file_mime_type: "application/pdf",
    file_size_bytes: 2048,
    storage_bucket: "event-uploads",
    storage_path: "events/event-1/client/upload-1-floor-plan.pdf",
    status: "needs_review",
    uploaded_by: "client",
    metadata: {
      source: "client_portal",
      status: "needs_review",
    },
  });
});

test("uploads are typed by extension and must match their first bytes", async () => {
  const { detectUploadMimeType, verifyClientUploadContent, validateClientUploadFile, ClientUploadRejectedError } =
    await import("../../src/lib/client/uploads.ts");
  const bytes = (...values) => new Uint8Array(values);
  const text = (value) => new TextEncoder().encode(value);

  assert.equal(detectUploadMimeType(text("%PDF-1.7 ...")), "application/pdf");
  assert.equal(detectUploadMimeType(bytes(0xff, 0xd8, 0xff, 0xe0)), "image/jpeg");
  assert.equal(
    detectUploadMimeType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)),
    "image/png",
  );
  assert.equal(
    detectUploadMimeType(new Uint8Array([0, 0, 0, 24, ...text("ftypheic"), 0, 0])),
    "image/heif",
  );
  assert.equal(detectUploadMimeType(text("<html><script>")), null);

  // Windows often sends no type for HEIC: the extension decides.
  const heic = validateClientUploadFile({ name: "IMG_1.HEIC", size: 10, type: "" });
  assert.equal(heic.fileMimeType, "image/heic");
  assert.equal(
    verifyClientUploadContent(heic, new Uint8Array([0, 0, 0, 24, ...text("ftypmif1")])),
    "image/heic",
  );

  const pdf = validateClientUploadFile({ name: "plan.pdf", size: 10, type: "application/pdf" });
  assert.throws(
    () => verifyClientUploadContent(pdf, text("MZ\x90\x00 not a pdf")),
    (error) => error instanceof ClientUploadRejectedError && error.reason === "type",
  );

  // A PDF type with a .html name is refused before reading the file.
  assert.throws(
    () => validateClientUploadFile({ name: "page.html", size: 10, type: "application/pdf" }),
    (error) => error instanceof ClientUploadRejectedError && error.reason === "type",
  );
});

test("each event takes up to 100 client files or 500 MB", async () => {
  const {
    assertClientUploadAllowance,
    MAX_CLIENT_UPLOADS_PER_EVENT,
    MAX_CLIENT_UPLOAD_BYTES_PER_EVENT,
  } = await import("../../src/lib/client/uploads.ts");
  assert.equal(MAX_CLIENT_UPLOADS_PER_EVENT, 100);
  assert.equal(MAX_CLIENT_UPLOAD_BYTES_PER_EVENT, 500 * 1024 * 1024);

  assert.doesNotThrow(() => assertClientUploadAllowance(new Array(99).fill(1000), 1000));
  assert.throws(() => assertClientUploadAllowance(new Array(100).fill(1000), 1000), /upload limit/);
  const mb = 1024 * 1024;
  assert.doesNotThrow(() => assertClientUploadAllowance([475 * mb], 25 * mb));
  assert.throws(() => assertClientUploadAllowance([476 * mb], 25 * mb), /upload limit/);
});
