// PandaDoc keeps working on a document for a few seconds after it is created
// or edited, even once its status reads "draft". A send in that window gets a
// 409 "The document isn't ready for a status transition yet", and PandaDoc
// asks callers to retry. The 409 means nothing was sent, so repeating it can't
// email the client twice; any other failure (a timeout included) might have
// gone through, so it is returned as is. Import-free so it's tested directly:
// tests/pandadoc/send-retry.test.mjs.

type SendResult = { ok: true } | { ok: false; error: string; status?: number };

// Waits before each new try: 10 seconds in all, since a coordinator is
// watching the form.
export const SEND_RETRY_WAITS_MS = [1_000, 2_000, 3_000, 4_000];

export function isDocumentNotReady(result: SendResult): boolean {
  return (
    !result.ok &&
    result.status === 409 &&
    /(?:isn['’]t|is not) ready/i.test(result.error)
  );
}

export async function sendWhenReady<T extends SendResult>(
  send: () => Promise<T>,
  sleep: (ms: number) => Promise<unknown> = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  let result = await send();
  for (const wait of SEND_RETRY_WAITS_MS) {
    if (!isDocumentNotReady(result)) break;
    await sleep(wait);
    result = await send();
  }
  return result;
}
