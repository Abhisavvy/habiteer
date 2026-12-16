import { describe, it, expect } from "vitest";
import { geminiModel, ModelBusyError, ModelError } from "../gemini";

const PROMPT = { system: "rules", user: "data", schema: { type: "object", properties: { a: { type: "string" } }, required: ["a"] } };

type Call = { url: string; init: RequestInit };
function fakeFetch(responses: { status: number; body: unknown }[]) {
  const calls: Call[] = [];
  const fn = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const r = responses.shift()!;
    return new Response(JSON.stringify(r.body), { status: r.status });
  };
  return { fn, calls };
}
const answer = (obj: unknown) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] });

describe("geminiModel", () => {
  it("posts to the model's generateContent with the key in a header, never in the URL", async () => {
    const { fn, calls } = fakeFetch([{ status: 200, body: answer({ a: "x" }) }]);
    const model = geminiModel(fn, "KEY123", "gemini-test-flash");
    expect(await model.generate(PROMPT)).toEqual({ a: "x" });
    expect(calls[0].url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-test-flash:generateContent");
    expect(calls[0].url).not.toContain("KEY123");
    expect((calls[0].init.headers as Record<string, string>)["x-goog-api-key"]).toBe("KEY123");
  });

  it("sends the system rules separately from the pantry data, and asks for JSON against the schema", async () => {
    const { fn, calls } = fakeFetch([{ status: 200, body: answer({ a: "x" }) }]);
    await geminiModel(fn, "K", "m").generate(PROMPT);
    const body = JSON.parse(calls[0].init.body as string);
    expect(body.systemInstruction.parts[0].text).toBe("rules");
    expect(body.contents[0].parts[0].text).toBe("data");
    expect(body.generationConfig.responseFormat.text).toEqual({ mimeType: "application/json", schema: PROMPT.schema });
  });

  it("falls back to the older JSON fields when the API rejects responseFormat", async () => {
    const { fn, calls } = fakeFetch([
      { status: 400, body: { error: { message: 'Invalid JSON payload received. Unknown name "responseFormat"' } } },
      { status: 200, body: answer({ a: "y" }) },
    ]);
    expect(await geminiModel(fn, "K", "m").generate(PROMPT)).toEqual({ a: "y" });
    const second = JSON.parse(calls[1].init.body as string);
    expect(second.generationConfig).toEqual({ responseMimeType: "application/json", responseSchema: PROMPT.schema });
  });

  it("also falls back when the API names the field in snake case (seen live, Dec 2026)", async () => {
    const { fn, calls } = fakeFetch([
      { status: 400, body: { error: { code: 400, message: "Invalid value at 'generation_config.response_format.text.mime_type'" } } },
      { status: 200, body: answer({ a: "z" }) },
    ]);
    expect(await geminiModel(fn, "K", "m").generate(PROMPT)).toEqual({ a: "z" });
    expect(JSON.parse(calls[1].init.body as string).generationConfig.responseMimeType).toBe("application/json");
  });

  it("reports a free-tier limit as busy", async () => {
    const { fn } = fakeFetch([{ status: 429, body: { error: { message: "quota" } } }]);
    await expect(geminiModel(fn, "K", "m").generate(PROMPT)).rejects.toBeInstanceOf(ModelBusyError);
  });

  it("reports other failures, and text that is not JSON, as model errors", async () => {
    const bad = fakeFetch([{ status: 500, body: {} }]);
    await expect(geminiModel(bad.fn, "K", "m").generate(PROMPT)).rejects.toBeInstanceOf(ModelError);
    const notJson = fakeFetch([{ status: 200, body: { candidates: [{ content: { parts: [{ text: "Sure! Here you go" }] } }] } }]);
    await expect(geminiModel(notJson.fn, "K", "m").generate(PROMPT)).rejects.toBeInstanceOf(ModelError);
  });
});
