import { describe, expect, it } from "vitest";
import {
  applyVoiceToFillField,
  fillFieldInputMode,
  fillFieldKind,
  fillFieldStoredText,
  voiceTextForFillField,
} from "../apps/web/src/lib/fill-field-input";

/*
 * Tapping a template blank on a tablet opens a box for it (FillFieldEditor).
 * These are the parts of that box that decide the keyboard and how spoken
 * words land, using the blanks the Service Call templates actually have.
 */

describe("fillFieldKind", () => {
  it("reads the kind from the Service Call blanks", () => {
    expect(fillFieldKind("Customer name")).toBe("text");
    expect(fillFieldKind("Phone")).toBe("phone");
    expect(fillFieldKind("WO number")).toBe("text");
    expect(fillFieldKind("Time")).toBe("time");
    expect(fillFieldKind("Date")).toBe("date");
    expect(fillFieldKind("Qty")).toBe("number");
    expect(fillFieldKind("####")).toBe("number");
    expect(fillFieldKind("Notes")).toBe("long");
    expect(fillFieldKind("Yes / no")).toBe("text");
    expect(fillFieldKind("")).toBe("text");
  });

  it("brings up a number pad only for numbers and phones", () => {
    expect(fillFieldInputMode("number")).toBe("decimal");
    expect(fillFieldInputMode("phone")).toBe("tel");
    expect(fillFieldInputMode("text")).toBe("text");
    expect(fillFieldInputMode("date")).toBe("text");
  });
});

describe("voiceTextForFillField", () => {
  it("drops the sentence full stop from a one-line blank", () => {
    expect(voiceTextForFillField("Jake Miller.", "text")).toBe("Jake Miller");
  });

  it("keeps only the digits of a spoken phone number", () => {
    expect(voiceTextForFillField("nine one six, five five five, 0 1 2 3.", "phone")).toBe(
      "9165550123",
    );
  });

  it("pulls the number out of a spoken reading", () => {
    expect(voiceTextForFillField("About 12.5 amps.", "number")).toBe("12.5");
    expect(voiceTextForFillField("four", "number")).toBe("4");
    expect(voiceTextForFillField("1,200", "number")).toBe("1200");
  });

  it("keeps the words when a number blank hears no number", () => {
    expect(voiceTextForFillField("Not measured.", "number")).toBe("Not measured");
  });

  it("keeps a long answer as spoken", () => {
    expect(voiceTextForFillField("Coil was dirty. Cleaned it.", "long")).toBe(
      "Coil was dirty. Cleaned it.",
    );
  });
});

describe("applyVoiceToFillField", () => {
  it("replaces a one-line blank, adds to a long one", () => {
    expect(applyVoiceToFillField("Old", "Jake Miller.", "text")).toBe("Jake Miller");
    expect(applyVoiceToFillField("First line", "Second.", "long")).toBe("First line\nSecond.");
    expect(applyVoiceToFillField("Kept", "   ", "text")).toBe("Kept");
  });
});

describe("fillFieldStoredText", () => {
  it("joins lines, since a blank sits inside a line of the document", () => {
    expect(fillFieldStoredText(" a \n\n b ")).toBe("a b");
    expect(fillFieldStoredText("")).toBe("");
  });
});
