import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyVoiceToField, spokenEmail, voiceFieldText } from "../apps/mobile/src/lib/voice-input";

/*
 * Speak-to-fill on New project.
 *
 * Jon, testing on a tablet, wants a mic beside every New project field so he
 * can say the customer, the address, the contact and the job number instead of
 * typing them. The words come back as a sentence; these check that each kind
 * of field gets them in the shape it holds.
 */

describe("voiceFieldText", () => {
  it("drops the full stop a transcription ends a name with", () => {
    expect(voiceFieldText("Jake Miller.")).toBe("Jake Miller");
    expect(voiceFieldText("  Sacramento!  ")).toBe("Sacramento");
  });

  it("keeps only digits in a number-pad field, spelled-out ones included", () => {
    expect(voiceFieldText("95829.", { keyboardType: "number-pad" })).toBe("95829");
    expect(voiceFieldText("Nine five eight two nine", { keyboardType: "number-pad" })).toBe(
      "95829",
    );
  });

  it("turns a spoken email into one in a contact field", () => {
    expect(voiceFieldText("Jake at Gmail dot com.", { autoCapitalize: "none" })).toBe(
      "jake@gmail.com",
    );
    expect(voiceFieldText("916 555 1234.", { autoCapitalize: "none" })).toBe("916 555 1234");
  });

  it("leaves a multi-line note as said", () => {
    expect(voiceFieldText("Gate code is 1234.", { multiline: true })).toBe("Gate code is 1234.");
  });
});

describe("spokenEmail", () => {
  it("is null for words that are not an address", () => {
    expect(spokenEmail("meet at the shop")).toBeNull();
  });
});

describe("applyVoiceToField", () => {
  it("replaces a one-line field and adds to a multi-line one", () => {
    expect(applyVoiceToField("Jak", "Jake.")).toBe("Jake");
    expect(applyVoiceToField("First line", "Second.", { multiline: true })).toBe(
      "First line\nSecond.",
    );
  });

  it("keeps the value when nothing was heard", () => {
    expect(applyVoiceToField("Jake", "  ")).toBe("Jake");
  });
});

describe("New project fields", () => {
  const screen = readFileSync("apps/mobile/app/(app)/project-new.tsx", "utf8");

  it("wraps the form in the shared recorder and gives every field a mic", () => {
    expect(screen).toContain("<VoiceInputProvider>");
    for (const label of [
      "Customer",
      "Street",
      "City",
      "State",
      "Zip",
      "Project name",
      "Client contact",
      "Project number",
    ]) {
      expect(screen, label).toMatch(new RegExp(`label="${label}"\\s+voice\\b`));
    }
  });
});
