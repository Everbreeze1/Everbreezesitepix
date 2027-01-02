import { describe, expect, it } from "vitest";
import {
  builtReportMaking,
  cleanCaption,
  photoDatesZone,
  photoTakenLabel,
  splitReportMark,
  withPhotoDates,
} from "@everlumen/shared";
import { buildReportDocument } from "../apps/mobile/src/api/report-document";

/* "The pictures dates and time stamp is too much info. That should be optional." */
describe("the camera's own date stamp is not a caption", () => {
  it.each([
    "Photo 12/31/2026, 9:52:23 AM",
    "Photo 12/31/2026, 9:52:23\u202fAM",
    "Photo 31/12/2026, 09:52:23",
    "Photo 31.12.2026, 09:52:23",
    "Photo 2026-12-31, 9:52:23 a.m.",
  ])("drops %s", (stamp) => expect(cleanCaption(stamp)).toBeNull());

  it.each([
    "Photo 12/31/2026, 9:52:23 AM leak at the return",
    "Photo 3 of the north wall crack",
    "Photo 12/31 after repair",
  ])("keeps %s", (words) => expect(cleanCaption(words)).toBe(words));
});

describe("showing date and time on a report's photos", () => {
  const made = "Work at Oak Street\n\n<!-- ai:job -->";

  it("is off until somebody turns it on", () => expect(photoDatesZone(made)).toBeNull());

  it("turns on and off without losing the words or what wrote the report", () => {
    const on = withPhotoDates(made, true);
    expect(photoDatesZone(on)).toBeTruthy();
    expect(builtReportMaking(on)).toBe("job");
    expect(withPhotoDates(on, true)).toBe(on);
    expect(withPhotoDates(on, false)).toBe(made);
    expect(withPhotoDates(withPhotoDates(null, true), false)).toBeNull();
  });

  it("survives the write-up being edited in the app", () => {
    const { text, mark } = splitReportMark(withPhotoDates(made, true));
    expect(text).toBe("Work at Oak Street");
    const saved = `New words\n\n${mark}`;
    expect(photoDatesZone(saved)).toBeTruthy();
    expect(builtReportMaking(saved)).toBe("job");
  });

  it("prints the time where the work was, not where the server is", () => {
    expect(photoTakenLabel("2026-12-31T17:52:23Z", "America/Los_Angeles")).toBe(
      "Dec 31, 2026, 9:52 AM",
    );
    expect(photoTakenLabel("2026-12-31T17:52:23Z", "Not/AZone")).toBe("Dec 31, 2026, 5:52 PM");
    expect(photoTakenLabel(null)).toBeNull();
  });

  it("reaches the phone's page only when on", () => {
    const page = (summary: string) =>
      buildReportDocument({
        report: {
          title: "R",
          subtitle: null,
          summary,
          created_at: "2027-01-02T00:00:00Z",
          photos_per_page: 2,
          cover_enabled: false,
          cover_show_project_name: false,
          cover_show_address: false,
          cover_show_date: false,
          cover_show_author: false,
          cover_photo_ids: [],
        },
        sections: [
          {
            id: "s",
            title: "S",
            body: null,
            photos: [{ photo_id: "a", caption: "Photo 12/31/2026, 9:52:23 AM" }],
          },
        ],
        urls: {},
        takenAt: { a: "2026-12-31T17:52:23Z" },
        project: null,
        company: null,
        authorName: null,
      }).pages[0].photos[0];
    expect(page(made)).toMatchObject({ caption: "", taken: null });
    expect(page(`${made}\n<!-- photo-dates:America/Los_Angeles -->`).taken).toBe(
      "Dec 31, 2026, 9:52 AM",
    );
  });
});
