/**
 * What kind of box a template blank opens, and how spoken words land in it.
 *
 * Jon, testing a Service Call document on a tablet: tapping the highlighted
 * blanks ("[Customer name]", "[Phone]", "[Time]") opened nothing. A blank is an
 * empty inline node inside one big contenteditable, and a touch screen will
 * not put a caret inside an empty inline box, so there was nowhere to type.
 * Now a tap opens a small box for that one blank, with the right keyboard and
 * a mic, and the value is written back into the document, which still reads
 * as an ordinary document.
 *
 * The kind is read from the blank's own label, because that is all a template
 * says about it. Anything unclear stays plain text: a wrong number pad is
 * worse than a full keyboard, since a work order "number" can have letters.
 *
 * Plain module, no DOM, so it can be tested on its own.
 */

export type FillFieldKind = "text" | "long" | "number" | "phone" | "date" | "time";

/** The kind of input a blank labelled `label` should open. */
export function fillFieldKind(label: string): FillFieldKind {
  const l = label.trim().toLowerCase();
  if (!l) return "text";
  if (/\b(phone|tel|telephone|mobile|cell)\b/.test(l)) return "phone";
  if (/\b(date|due)\b/.test(l)) return "date";
  if (/\b(time|arrival|departure)\b/.test(l)) return "time";
  if (
    /\b(qty|quantity|count|amount|cost|price|total|psi|amps?|volts?|voltage|cfm|ppm|hours|hrs|reading|temp|temperature|percent)\b/.test(
      l,
    ) ||
    /[$%°µ]/.test(l) ||
    /^#+$/.test(l)
  ) {
    return "number";
  }
  if (
    /\b(notes?|description|describe|details|comments?|summary|findings?|observations?|explanation|scope|work performed|recommendations?)\b/.test(
      l,
    )
  ) {
    return "long";
  }
  return "text";
}

/** The `inputMode` that brings up the right on-screen keyboard. */
export function fillFieldInputMode(kind: FillFieldKind): "text" | "decimal" | "tel" {
  if (kind === "number") return "decimal";
  if (kind === "phone") return "tel";
  return "text";
}

const DIGIT_WORDS: Record<string, string> = {
  zero: "0",
  oh: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
};

/** "nine five 8 two" -> "9 5 8 2"; anything not a digit word is left alone. */
function spellDigits(text: string): string {
  return text.replace(/\b[a-z]+\b/gi, (word) => DIGIT_WORDS[word.toLowerCase()] ?? word);
}

/**
 * The transcription as this blank should hold it.
 *
 * A transcription comes back as a sentence ("Jake Miller."), which is wrong
 * for a name, so a one-line blank drops the closing punctuation. A number
 * blank keeps the number ("twelve point five" is left as spoken if it has no
 * digits at all, rather than emptied). A phone blank keeps digits and a
 * leading +.
 */
export function voiceTextForFillField(words: string, kind: FillFieldKind): string {
  const spoken = words.trim().replace(/\s+/g, " ");
  if (!spoken) return "";
  if (kind === "long") return spoken;

  if (kind === "phone") {
    const digits = spellDigits(spoken).replace(/[^\d+]/g, "");
    return digits || spoken.replace(/[.!?,;:]+$/, "");
  }

  if (kind === "number") {
    const spelled = spellDigits(spoken).replace(/\bpoint\b/gi, ".");
    const number = /-?\d[\d,]*(?:\s*\.\s*\d+)?/.exec(spelled)?.[0];
    if (number) return number.replace(/[\s,]/g, "");
  }

  return spoken.replace(/[.!?,;:]+$/, "").trim();
}

/**
 * The blank's new value once `words` were spoken into it. A one-line blank is
 * replaced by what was said; a long one is added to, on a new line.
 */
export function applyVoiceToFillField(
  current: string,
  words: string,
  kind: FillFieldKind,
): string {
  const text = voiceTextForFillField(words, kind);
  if (!text) return current;
  if (kind !== "long") return text;
  const before = current.replace(/\s+$/, "");
  return before ? `${before}\n${text}` : text;
}

/** Today, as a document would print it: "Dec 13, 2026". */
export function todayForDocument(now: Date = new Date()): string {
  return now.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** The time now, as a document would print it: "2:05 PM". */
export function nowForDocument(now: Date = new Date()): string {
  return now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/**
 * The text a blank's node should hold. ProseMirror text nodes cannot hold a
 * line break, and a blank is inline, so a long answer's lines are joined.
 */
export function fillFieldStoredText(value: string): string {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ");
}
