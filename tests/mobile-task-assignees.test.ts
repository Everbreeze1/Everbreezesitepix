import { describe, expect, it } from "vitest";
import { assignableMembers } from "../apps/mobile/src/api/task-mentions";

/*
 * Who a task can be given to from the phone.
 *
 * The picker read `user_id` off `getProjectContributors`, which sends `userId`.
 * Every id was undefined, so everybody showed as selected and nobody could be
 * assigned. It also listed only people who had already added something to the
 * project instead of the team.
 */

const sam = { user_id: "u-sam", profile: { full_name: "Sam", email: "sam@site.test" } };
const dana = { user_id: "u-dana", profile: { full_name: "Dana", email: "dana@site.test" } };

describe("assignableMembers", () => {
  it("lists the whole team, including people new to the project", () => {
    const people = assignableMembers(
      [sam, dana],
      [{ userId: "u-sam", fullName: null, email: "old@site.test" }],
    );
    expect(people).toEqual([
      { user_id: "u-dana", full_name: "Dana", email: "dana@site.test" },
      { user_id: "u-sam", full_name: "Sam", email: "sam@site.test" },
    ]);
  });

  it("keeps a contributor who has left the team, with a real id", () => {
    const people = assignableMembers(
      [sam],
      [{ userId: "u-lee", fullName: "Lee", email: "lee@site.test" }],
    );
    expect(people.map((person) => person.user_id)).toEqual(["u-lee", "u-sam"]);
  });

  it("never lists somebody without an id", () => {
    const broken = { user_id: "u-lee" } as unknown as {
      userId: string;
      fullName: string | null;
      email: string | null;
    };
    expect(assignableMembers([], [broken])).toEqual([]);
  });
});
