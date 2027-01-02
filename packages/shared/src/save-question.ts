/** The words on "Save or discard?", the same on the website and in the app. */
export type NewKind = "report" | "document";

export interface SaveQuestion {
  title: string;
  body: string;
  save: string;
  discard: string;
}

/** `made` is what was just created, or null when something older was changed. */
export function saveQuestion(made: NewKind | null): SaveQuestion {
  if (!made)
    return {
      title: "Save your changes?",
      body: "Discard puts it back to how it was when you opened it.",
      save: "Save changes",
      discard: "Discard changes",
    };
  const tab = made === "report" ? "Reports" : "Documents";
  return {
    title: `Save this ${made}?`,
    body: `Save keeps it in this project's ${tab}. Discard deletes it.`,
    save: `Save ${made}`,
    discard: "Discard",
  };
}
