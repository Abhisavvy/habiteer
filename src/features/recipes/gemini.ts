import type { ModelPrompt, RecipeModel } from "./types";

/** The free tier said "too many requests". The screen says "Kitchen's busy, try again in a minute". */
export class ModelBusyError extends Error {}
/** Anything else: an API error, an empty answer, or text that is not JSON. */
export class ModelError extends Error {}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

/**
 * Gemini adapter. `fetch` is injected, so Vitest runs it with a fake and the
 * Edge Function passes the real one. The key travels in the x-goog-api-key
 * header, never in the URL, so it cannot end up in a log line.
 *
 * `baseUrl` exists only for local smoke tests against a stand-in server.
 *
 * Uses the documented `generationConfig.responseFormat.text` JSON schema, and
 * falls back once to the older `responseMimeType` + `responseSchema` fields if
 * the API rejects the newer name.
 */
export function geminiModel(fetchFn: Fetch, apiKey: string, model: string, baseUrl: string = BASE): RecipeModel {
  const url = `${baseUrl}/${encodeURIComponent(model)}:generateContent`;

  async function call(prompt: ModelPrompt, legacy: boolean): Promise<Response> {
    const generationConfig = legacy
      ? { responseMimeType: "application/json", responseSchema: prompt.schema }
      : { responseFormat: { text: { mimeType: "application/json", schema: prompt.schema } } };
    return fetchFn(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: prompt.system }] },
        contents: [{ role: "user", parts: [{ text: prompt.user }] }],
        generationConfig,
      }),
    });
  }

  return {
    async generate(prompt) {
      let res = await call(prompt, false);
      if (res.status === 400) {
        const text = await res.text();
        // The live API names the field "response_format" in its errors.
        if (/response_?format/i.test(text)) res = await call(prompt, true);
        else throw new ModelError(`gemini 400: ${text.slice(0, 200)}`);
      }
      if (res.status === 429) throw new ModelBusyError("gemini rate limit");
      if (!res.ok) throw new ModelError(`gemini ${res.status}`);
      const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
      try {
        return JSON.parse(text);
      } catch {
        throw new ModelError("gemini answer was not JSON");
      }
    },
  };
}
