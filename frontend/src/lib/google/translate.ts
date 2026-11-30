/**
 * Google Cloud Translation (v2) helper used *server-side only* to generate
 * Kannada translations for interface strings and business terminology.
 *
 * Only UI strings / master-data labels are ever sent — never employee names,
 * addresses, identity numbers or any other personal record.
 */

const API_KEY = () => process.env.GOOGLE_TRANSLATE_API_KEY?.trim() ?? "";
const ENDPOINT = "https://translation.googleapis.com/language/translate/v2";

export function translateConfigured(): boolean {
  return API_KEY().length > 0;
}

export class TranslateError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.status = status;
  }
}

function decodeEntities(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

/** Translates a batch of short strings from English into `target`. */
export async function translateTexts(texts: string[], target = "kn"): Promise<string[]> {
  if (!translateConfigured()) throw new TranslateError("Google Translation is not configured", 503);
  if (!texts.length) return [];

  const output: string[] = [];

  for (let offset = 0; offset < texts.length; offset += 50) {
    const batch = texts.slice(offset, offset + 50);
    let response: Response;
    try {
      response = await fetch(`${ENDPOINT}?key=${encodeURIComponent(API_KEY())}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ q: batch, target, source: "en", format: "text" }),
        signal: AbortSignal.timeout(15_000),
        cache: "no-store",
      });
    } catch {
      throw new TranslateError("The translation service is unreachable", 504);
    }

    if (!response.ok) {
      if (response.status === 429) throw new TranslateError("Translation quota exceeded", 429);
      if (response.status === 400) throw new TranslateError("Translation request was rejected", 400);
      throw new TranslateError(`Translation service error (${response.status})`, 502);
    }

    const payload = (await response.json().catch(() => ({}))) as {
      data?: { translations?: { translatedText?: string }[] };
    };
    const translations = payload.data?.translations ?? [];
    for (let index = 0; index < batch.length; index++) {
      output.push(decodeEntities(translations[index]?.translatedText ?? batch[index]));
    }
  }

  return output;
}
