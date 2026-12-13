import type { KeyboardTypeOptions } from "react-native";
import { appendTranscript } from "./voice-note";

/**
 * Spoken words for a form field, cleaned up for the box they land in.
 *
 * Jon wants a microphone beside every field on New project (customer, street,
 * city, state, zip, project name, contact, project number) so he can say the
 * value instead of typing it on a tablet in the truck. The words come from the
 * same recorder and server transcription as photo voice notes; this module
 * decides what the field gets.
 *
 * A transcription is written as a sentence ("Jake Miller."), which is wrong
 * for a name or a city, so a one-line field drops the closing punctuation. A
 * number-pad field (zip) keeps only digits, spelled-out ones included ("nine
 * five eight two nine" is 95829). A spoken email ("jake at gmail dot com")
 * becomes one. A one-line field is replaced by what was said, because saying
 * the customer's name again means "that's the name", not "add this to it". A
 * multi-line field (a note) is added to, on a new line, as photo notes are.
 *
 * Plain module, no React Native runtime, so it can be tested on its own.
 */

export type VoiceFieldShape = {
  multiline?: boolean;
  keyboardType?: KeyboardTypeOptions;
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
};

const DIGIT_WORDS: Record<string, string> = {
  zero: "0",
  oh: "0",
  o: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  for: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
};

const NUMERIC = new Set<string>(["number-pad", "numeric", "decimal-pad", "phone-pad"]);

/** "nine five 8 two" -> "9 5 8 2"; anything not a digit word is left alone. */
function spellDigits(text: string): string {
  return text.replace(/\b[a-z]+\b/gi, (word) => DIGIT_WORDS[word.toLowerCase()] ?? word);
}

/** "Jake at Gmail dot com" -> "jake@gmail.com", when it reads as an address. */
export function spokenEmail(text: string): string | null {
  const t = text.trim().replace(/[.!?,;:]+$/, "");
  if (/^\S+@\S+\.\S+$/.test(t)) return t.toLowerCase();
  if (
    !/\s(at|@)\s/i.test(t) ||
    !/(\sdot\s|\.)\s*(com|net|org|edu|gov|us|co|io|biz|info)\b/i.test(t)
  ) {
    return null;
  }
  const joined = t
    .replace(/\s+at\s+/gi, "@")
    .replace(/\s+dot\s+/gi, ".")
    .replace(/\s+underscore\s+/gi, "_")
    .replace(/\s+(dash|hyphen)\s+/gi, "-")
    .replace(/\s+/g, "")
    .toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(joined) ? joined : null;
}

/** The transcription as this field should hold it on its own. */
export function voiceFieldText(words: string, shape: VoiceFieldShape = {}): string {
  const spoken = words.trim();
  if (!spoken) return "";
  if (shape.multiline) return spoken;

  let text = spoken.replace(/\s+/g, " ");
  const keyboard = shape.keyboardType ?? "default";

  if (NUMERIC.has(keyboard)) {
    text = spellDigits(text);
    if (keyboard === "number-pad" || keyboard === "numeric") return text.replace(/\D/g, "");
    if (keyboard === "decimal-pad") return text.replace(/[^\d.]/g, "").replace(/\.$/, "");
    // phone-pad: digits, and a leading + for an international number.
    return text.replace(/[^\d+]/g, "");
  }

  if (keyboard === "email-address" || shape.autoCapitalize === "none") {
    const email = spokenEmail(text);
    if (email) return email;
  }

  return text.replace(/[.!?,;:]+$/, "").trim();
}

/** The field's new value once `words` were spoken into it. */
export function applyVoiceToField(
  current: string,
  words: string,
  shape: VoiceFieldShape = {},
): string {
  const text = voiceFieldText(words, shape);
  if (!text) return current;
  return shape.multiline ? appendTranscript(current, text) : text;
}
