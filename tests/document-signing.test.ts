import { describe, expect, it } from "vitest";
import {
  changeOrderSectionHtml,
  documentFieldHtml,
  fillSigningFields,
  missingSignatures,
  signingFields,
} from "@everlumen/shared";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const html =
  `<p>${documentFieldHtml("check", "Customer", "Approves")} ok <img src="x.jpg" alt="Roof"></p>` +
  `<p>${documentFieldHtml("text", "Owner", "Notes")}</p>` +
  `<p>${documentFieldHtml("signature", "Customer")}${documentFieldHtml("signature", "Owner")}</p>`;

describe("filling in a document sent for signature", () => {
  it("numbers only the fields that belong to somebody", () => {
    expect(signingFields(html).map((f) => [f.index, f.kind, f.who])).toEqual([
      [0, "check", "Customer"],
      [1, "text", "Owner"],
      [2, "signature", "Customer"],
      [3, "signature", "Owner"],
    ]);
    expect(signingFields(changeOrderSectionHtml("")).every((f) => f.who === "Customer")).toBe(true);
  });

  it("keeps each field's number as people sign in turn", () => {
    const first = fillSigningFields(html, "customer", { 0: "X", 2: PNG });
    expect(missingSignatures(first, "Customer")).toEqual([]);
    expect(missingSignatures(first, "Owner").map((f) => f.index)).toEqual([3]);
    const second = fillSigningFields(first, "Owner", { 1: "<b>$& hi</b>", 3: PNG });
    expect(signingFields(second).every((f) => f.filled)).toBe(true);
    expect(second).toContain("&lt;b&gt;$&amp; hi&lt;/b&gt;");
  });

  it("refuses what the signer may not do", () => {
    const fill = (who: string, a: Record<number, string>) => () => fillSigningFields(html, who, a);
    expect(fill("Customer", { 3: PNG })).toThrow("someone else");
    expect(fill("Customer", { 9: "X" })).toThrow("not in this document");
    expect(fill("Customer", { 0: "no" })).toThrow("ticked");
    expect(fill("Customer", { 2: 'data:image/png;base64,AA" onload="x' })).toThrow("sign again");
    const signed = fillSigningFields(html, "Customer", { 2: PNG });
    expect(() => fillSigningFields(signed, "Customer", { 2: PNG })).toThrow("already");
  });
});
