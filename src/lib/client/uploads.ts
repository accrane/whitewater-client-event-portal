import type { Database } from "@/types/database";

const MAX_UPLOAD_SIZE_BYTES = 25 * 1024 * 1024;
const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/heic",
  "image/heif",
]);

// The file name's extension decides the stored type; the browser's type is
// only a hint (Windows often sends none for HEIC), and the file's first bytes
// must agree (detectUploadMimeType).
const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  heic: "image/heic",
  heif: "image/heif",
};

// Per-event allowance for client uploads, so a forwarded portal link can't
// fill the storage bucket: 100 files or 500 MB, whichever comes first.
export const MAX_CLIENT_UPLOADS_PER_EVENT = 100;
export const MAX_CLIENT_UPLOAD_BYTES_PER_EVENT = 500 * 1024 * 1024;

// A file the portal turns away for a reason the client can fix. The upload
// action shows a message for `reason` instead of an error page.
export type ClientUploadRejection = "type" | "size" | "limit";

export class ClientUploadRejectedError extends Error {
  readonly reason: ClientUploadRejection;

  constructor(reason: ClientUploadRejection, message: string) {
    super(message);
    this.name = "ClientUploadRejectedError";
    this.reason = reason;
  }
}

export const CLIENT_UPLOAD_BUCKET = "event-uploads";

export type ClientUploadFileInput = {
  name: string;
  size: number;
  type: string;
};

export type ValidatedClientUploadFile = {
  fileName: string;
  fileMimeType: string;
  fileSizeBytes: number;
};

type UploadInsert = Database["public"]["Tables"]["uploads"]["Insert"];

export function validateClientUploadFile(
  file: ClientUploadFileInput,
): ValidatedClientUploadFile {
  const fileName = file.name.trim();
  const fileMimeType = file.type.trim().toLowerCase();

  if (!fileName) {
    throw new Error("Unable to upload file: file name is required");
  }

  if (file.size <= 0) {
    throw new Error("Unable to upload file: file is empty");
  }

  if (file.size > MAX_UPLOAD_SIZE_BYTES) {
    throw new ClientUploadRejectedError(
      "size",
      "Unable to upload file: file must be 25 MB or smaller",
    );
  }

  const extensionMimeType = mimeTypeForFileName(fileName);
  const browserTypeFits =
    ALLOWED_UPLOAD_MIME_TYPES.has(fileMimeType) ||
    fileMimeType === "" ||
    fileMimeType === "application/octet-stream";

  if (!extensionMimeType || !browserTypeFits) {
    throw new ClientUploadRejectedError(
      "type",
      "Unable to upload file: unsupported file type",
    );
  }

  return {
    fileName,
    fileMimeType: extensionMimeType,
    fileSizeBytes: file.size,
  };
}

export function mimeTypeForFileName(fileName: string): string | null {
  const extension = /\.([a-z0-9]+)$/i.exec(fileName.trim())?.[1]?.toLowerCase();
  return extension ? (MIME_BY_EXTENSION[extension] ?? null) : null;
}

const HEIF_BRANDS = new Set([
  "heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1",
]);

// What the file's first bytes say it is, or null when it's none of the
// allowed types. HEIC and HEIF share a container, reported as image/heif.
export function detectUploadMimeType(bytes: Uint8Array): string | null {
  const ascii = (start: number, end: number) =>
    String.fromCharCode(...bytes.subarray(start, end));

  if (bytes.length >= 5 && ascii(0, 5) === "%PDF-") return "application/pdf";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b)
  ) {
    return "image/png";
  }
  if (bytes.length >= 12 && ascii(4, 8) === "ftyp" && HEIF_BRANDS.has(ascii(8, 12))) {
    return "image/heif";
  }
  return null;
}

// The file's contents must match its extension (a renamed .exe or .html
// fails). Returns the type to store it with.
export function verifyClientUploadContent(
  validated: ValidatedClientUploadFile,
  bytes: Uint8Array,
): string {
  const detected = detectUploadMimeType(bytes);
  const expected = validated.fileMimeType;
  const family = (mime: string) => (mime === "image/heic" ? "image/heif" : mime);

  if (!detected || family(detected) !== family(expected)) {
    throw new ClientUploadRejectedError(
      "type",
      "Unable to upload file: the file's contents don't match its type",
    );
  }
  return expected;
}

// Whether one more file of `newFileBytes` fits the event's allowance, given
// the sizes of the client uploads it already has.
export function assertClientUploadAllowance(
  existingFileSizes: number[],
  newFileBytes: number,
): void {
  const usedBytes = existingFileSizes.reduce((sum, size) => sum + (size || 0), 0);

  if (
    existingFileSizes.length + 1 > MAX_CLIENT_UPLOADS_PER_EVENT ||
    usedBytes + newFileBytes > MAX_CLIENT_UPLOAD_BYTES_PER_EVENT
  ) {
    throw new ClientUploadRejectedError(
      "limit",
      "Unable to upload file: this event has reached its upload limit",
    );
  }
}

export function buildClientUploadStoragePath({
  eventId,
  fileName,
  uploadId,
}: {
  eventId: string;
  fileName: string;
  uploadId: string;
}): string {
  const cleanEventId = eventId.trim();
  const cleanUploadId = uploadId.trim();

  if (!cleanEventId) {
    throw new Error("Unable to upload file: missing event ID");
  }

  if (!cleanUploadId) {
    throw new Error("Unable to upload file: missing upload ID");
  }

  return `events/${cleanEventId}/client/${cleanUploadId}-${slugifyFileName(fileName)}`;
}

export function buildClientUploadInsert({
  eventId,
  fileName,
  fileMimeType,
  fileSizeBytes,
  storageBucket,
  storagePath,
}: {
  eventId: string;
  fileName: string;
  fileMimeType: string;
  fileSizeBytes: number;
  storageBucket: string;
  storagePath: string;
}): UploadInsert {
  const cleanEventId = eventId.trim();
  const cleanBucket = storageBucket.trim();
  const cleanPath = storagePath.trim();
  const validatedFile = validateClientUploadFile({
    name: fileName,
    size: fileSizeBytes,
    type: fileMimeType,
  });

  if (!cleanEventId) {
    throw new Error("Unable to upload file: missing event ID");
  }

  if (!cleanBucket) {
    throw new Error("Unable to upload file: missing storage bucket");
  }

  if (!cleanPath) {
    throw new Error("Unable to upload file: missing storage path");
  }

  return {
    event_id: cleanEventId,
    file_name: validatedFile.fileName,
    file_mime_type: validatedFile.fileMimeType,
    file_size_bytes: validatedFile.fileSizeBytes,
    storage_bucket: cleanBucket,
    storage_path: cleanPath,
    status: "needs_review",
    uploaded_by: "client",
    metadata: {
      source: "client_portal",
      status: "needs_review",
    },
  };
}

function slugifyFileName(fileName: string): string {
  const trimmed = fileName.trim().toLowerCase();
  const sanitized = trimmed
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  return sanitized || "upload";
}
