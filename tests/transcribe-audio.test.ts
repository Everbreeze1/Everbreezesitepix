import { describe, it, expect, vi, afterEach } from "vitest";
import { transcribeAudio, transcribeAudioTimed } from "../apps/api/src/domains/ai/service";

/*
 * How audio is transcribed.
 *
 * Two bugs live here. First, every walkthrough came back "silent" because the
 * code POSTed to a Whisper-style endpoint Gemini does not have. Then the audio
 * went to the OpenAI-compatible chat endpoint as `input_audio`, which takes only
 * wav and mp3: every phone recording is AAC and was refused with
 * `400 Invalid audio format "aac"` (production log, 2026-12-26), so no snap on a
 * walkthrough ever got its caption. Audio now goes to Gemini's native endpoint.
 *
 * The live call cannot be made from CI, so these mock fetch and assert the
 * request that is built. Getting that shape wrong is the whole failure mode,
 * and it is invisible to a typecheck.
 */

const origFetch = globalThis.fetch;
const origKey = process.env.GEMINI_API_KEY;
afterEach(() => {
  globalThis.fetch = origFetch;
  process.env.GEMINI_API_KEY = origKey;
  vi.restoreAllMocks();
});

function mockFetch(responseText: string, ok = true, status = 200) {
  process.env.GEMINI_API_KEY = "test-key";
  const calls: Array<{ url: string; body: any; headers: any }> = [];
  globalThis.fetch = (async (url: string, init: any) => {
    calls.push({ url, body: JSON.parse(init.body), headers: init.headers });
    return {
      ok,
      status,
      json: async () => ({ candidates: [{ content: { parts: [{ text: responseText }] } }] }),
      text: async () => "error body",
    };
  }) as never;
  return calls;
}

describe("transcribeAudio", () => {
  it("posts to Gemini's native endpoint, with the key in a header", async () => {
    const calls = mockFetch("hello from the site");
    await transcribeAudio("QUJD", "wav");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(/\/v1beta\/models\/[\w.-]+:generateContent$/);
    // The OpenAI-compatible endpoint refuses AAC.
    expect(calls[0].url).not.toContain("/openai/");
    expect(calls[0].headers["x-goog-api-key"]).toBe("test-key");
    expect(calls[0].url).not.toContain("test-key");
  });

  it("sends a phone's AAC as inline audio beside the instruction", async () => {
    const calls = mockFetch("transcript");
    await transcribeAudio("QkFTRTY0", "aac");
    const parts = calls[0].body.contents[0].parts;
    expect(parts.find((p: any) => p.inlineData).inlineData).toEqual({
      mimeType: "audio/aac",
      data: "QkFTRTY0",
    });
    expect(parts.find((p: any) => p.text).text.toLowerCase()).toContain("transcribe");
  });

  it("names the browser's format by its mime type", async () => {
    const calls = mockFetch("x");
    await transcribeAudio("QQ", "webm");
    const audio = calls[0].body.contents[0].parts.find((p: any) => p.inlineData);
    expect(audio.inlineData.mimeType).toBe("audio/webm");
  });

  it("sends a walkthrough's timed transcription the same way", async () => {
    const calls = mockFetch("[0:02] The flashing is loose.\n[0:06] Replace the boot.");
    const lines = await transcribeAudioTimed("QQ", "aac", 10);
    expect(calls[0].url).toContain(":generateContent");
    expect(calls[0].body.contents[0].parts[1].inlineData.mimeType).toBe("audio/aac");
    expect(lines).toEqual([
      { start: 2, text: "The flashing is loose." },
      { start: 6, text: "Replace the boot." },
    ]);
  });

  it("joins the answer's parts and leaves out the model's own thinking", async () => {
    mockFetch("");
    globalThis.fetch = (async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                { text: "Listening...", thought: true },
                { text: "Loose " },
                { text: "boot." },
              ],
            },
          },
        ],
      }),
    })) as never;
    expect(await transcribeAudio("QQ", "aac")).toBe("Loose boot.");
  });

  it("treats an answer with no content as no speech", async () => {
    mockFetch("");
    globalThis.fetch = (async () => ({
      ok: true,
      status: 200,
      json: async () => ({ candidates: [{ finishReason: "STOP" }] }),
    })) as never;
    expect(await transcribeAudio("QQ", "aac")).toBe("");
  });

  it("returns the model's text, trimmed", async () => {
    mockFetch("  Checking the roof flashing now.  ");
    expect(await transcribeAudio("QQ", "wav")).toBe("Checking the roof flashing now.");
  });

  it("returns empty string when the model heard no speech, without throwing", async () => {
    // A silent recording is a real, non-error outcome - the caller renders a
    // silent walkthrough differently from a failed one.
    mockFetch("");
    await expect(transcribeAudio("QQ", "wav")).resolves.toBe("");
  });

  /*
   * WHAT CHANGED, AND WHY
   *
   * These used to assert that a provider failure threw an Error carrying the
   * upstream status in its text. It did - and with no `status` property, which
   * is what `jsonFromUnknownError` reads. So every one of them reached the
   * customer, and `api_audit_logs`, as HTTP 500 `internal_error`: the provider
   * throttling us, reported as this server crashing. Thirty of the hundred 5xx
   * on record were exactly this.
   *
   * What matters now is the status, not the prose, so that is what is asserted.
   */
  it("reports an upstream outage as 503, not as our own 500", async () => {
    mockFetch("nope", false, 500);
    const err = await transcribeAudio("QQ", "wav").catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err.status, "upstream failing is not a bug in this codebase").toBe(503);
    // Opted in, so the human-readable half reaches the toast while the raw
    // provider body stays in the server log.
    expect(err.expose).toBe(true);
    expect(err.message).not.toContain("error body");
  });

  it("reports a rate limit as 429 so the caller knows to retry", async () => {
    mockFetch("slow down", false, 429);
    const err = await transcribeAudio("QQ", "wav").catch((e) => e);
    expect(err.status).toBe(429);
    expect(err.message).toMatch(/try again/i);
  });

  it("reports exhausted credits as 402", async () => {
    mockFetch("no credits", false, 402);
    const err = await transcribeAudio("QQ", "wav").catch((e) => e);
    expect(err.status).toBe(402);
    expect(err.message).toMatch(/credits/i);
  });

  it("never leaks the raw provider body to the caller", async () => {
    // It goes to console.error for an operator; the customer gets a sentence.
    mockFetch("stack trace with internal hostnames", false, 503);
    const err = await transcribeAudio("QQ", "wav").catch((e) => e);
    expect(err.message).not.toContain("error body");
    expect(err.message.length).toBeLessThan(120);
  });
});
