import { beforeEach, describe, expect, it, vi } from "vitest";
import { documentFieldHtml } from "@everlumen/shared";
import { fakeDb } from "./doubles/signing-db";

let db = fakeDb();
const mail: { to: string; subject: string; text?: string; attachments?: unknown[] }[] = [];
let mailFails = false;
vi.mock("../apps/api/src/lib/supabase", () => ({ getSupabaseAdmin: () => db.client }));
vi.mock("../apps/api/src/lib/send-email", () => ({
  sendEmail: async (m: (typeof mail)[number]) => {
    if (mailFails) throw new Error("down");
    mail.push(m);
    return { id: "m" };
  },
}));
const s = await import("../apps/api/src/domains/projects/signing");

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const PAGE = "00000000-0000-4000-8000-000000000002";
const from = { ip: "203.0.113.9", userAgent: "Phone" };
const people = [
  { role: "Customer", name: "Sam Rivera", email: "Sam@example.com" },
  { role: "Owner", name: "Lee Park", email: "lee@example.com" },
];
const html =
  `<p>${documentFieldHtml("check", "Customer", "Approves")} ok</p>` +
  `<p>${documentFieldHtml("signature", "Customer")}</p><p>${documentFieldHtml("signature", "Owner")}</p>`;
const page = () => db.t.project_pages[0];
const signer = (n: number) => db.t.document_signers[n];
const send = (signers = people) => s.sendForSignatureService(db.ctx, { pageId: PAGE, signers });
const sign = (n: number, answers: Record<string, string>) =>
  s.signDocumentService(
    { token: signer(n).token, name: people[n].name, agreed: true, answers },
    from,
  );

beforeEach(() => {
  db = fakeDb(crypto.randomUUID());
  mail.length = 0;
  mailFails = false;
  db.t.project_pages.push({
    id: PAGE,
    project_id: "p1",
    folder_id: null,
    created_by: "u1",
    title: "Roof change order",
    content_html: html,
    header_html: null,
    footer_html: null,
  });
});

describe("send for signature", () => {
  it("asks one person at a time, then files and mails the signed copy", async () => {
    await send();
    expect(mail.map((m) => m.to)).toEqual(["sam@example.com"]);
    expect(mail[0].text).toContain(signer(0).token);
    expect((await s.getSigningService({ token: signer(1).token }, from)).status).toBe("waiting");
    await expect(sign(1, { 2: PNG })).rejects.toThrow("not your turn");

    const view = await s.getSigningService({ token: signer(0).token }, from);
    expect(view.status).toBe("ready");
    // The numbers in the page are the numbers the server fills in by.
    for (const f of view.fields!) expect(view.contentHtml).toContain(`data-field="${f.index}"`);

    expect(await sign(0, { 0: "X", 1: PNG })).toEqual({ status: "signed" });
    expect(mail.map((m) => m.to)).toEqual(["sam@example.com", "lee@example.com"]);
    expect(page().content_html).toBe(html);

    expect(await sign(1, { 2: PNG })).toEqual({ status: "completed" });
    expect(mail.slice(2).map((m) => [m.to, m.attachments?.length])).toEqual([
      ["sam@example.com", 1],
      ["lee@example.com", 1],
      ["boss@example.com", 1],
    ]);
    expect(page().content_html.match(/image\/png/g)).toHaveLength(2);
    expect(db.t.project_document_folders[0].name).toBe("Contracts");
    expect(page().folder_id).toBe(db.t.project_document_folders[0].id);
    expect(signer(0)).toMatchObject({ ip: from.ip, user_agent: "Phone", status: "signed" });
    const pdf = await s.getSigningPdfService({ token: signer(0).token });
    expect(Buffer.from(pdf.pdfBase64, "base64").subarray(0, 4).toString()).toBe("%PDF");
  });

  it("does not let a signer skip their signature or fill in somebody else's", async () => {
    await send();
    await expect(sign(0, { 0: "X" })).rejects.toThrow("Sign every place");
    await expect(sign(0, { 1: PNG, 2: PNG })).rejects.toThrow("someone else");
    expect(signer(0).status).toBe("sent");
  });

  it("will not send a document that leaves a signature without a signer", async () => {
    await expect(send([people[0]])).rejects.toThrow("Owner has a signature");
    await expect(send([...people, { ...people[0], role: "Nobody" }])).rejects.toThrow(
      "nothing for",
    );
    expect(mail).toEqual([]);
  });

  it("leaves nothing behind when the first email fails", async () => {
    mailFails = true;
    await expect(send()).rejects.toThrow("nothing was sent");
    expect(db.t.document_signings).toEqual([]);
  });

  it("keeps a signature when the next person's email fails, and Remind sends it", async () => {
    const { id } = await send();
    mailFails = true;
    expect(await sign(0, { 1: PNG })).toEqual({ status: "signed" });
    expect(signer(1).status).toBe("waiting");
    mailFails = false;
    await s.remindSignerService(db.ctx, { signingId: id });
    expect(signer(1).status).toBe("sent");
    await expect(s.remindSignerService(db.ctx, { signingId: id })).rejects.toThrow("an hour");
  });

  it("closes the links when cancelled or declined", async () => {
    const { id } = await send();
    await expect(send()).rejects.toThrow("already out");
    await s.cancelSigningService(db.ctx, { signingId: id });
    expect((await s.getSigningService({ token: signer(0).token }, from)).status).toBe("cancelled");
    await expect(sign(0, { 1: PNG })).rejects.toThrow("closed");
    await send();
    await s.declineSigningService({ token: signer(2).token, reason: "Too high" }, from);
    expect(mail.at(-1)).toMatchObject({ to: "boss@example.com" });
    expect(mail.at(-1)!.text).toContain("Too high");
  });
});
