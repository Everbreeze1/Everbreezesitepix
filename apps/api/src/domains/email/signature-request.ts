import * as React from "react";
import { render } from "@react-email/render";
import { SignatureRequestEmail } from "@everlumen/email-templates";
import { sendEmail } from "../../lib/send-email";

const clip = (value: string, max: number) => {
  const s = value.replace(/\s+/g, " ").trim();
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
};

/** The request, a reminder, or the finished copy. See signature-request.tsx. */
export async function sendSignatureEmail(opts: {
  to: string;
  kind: "request" | "reminder" | "completed" | "declined";
  signerName: string;
  documentTitle: string;
  projectName: string | null;
  senderName: string;
  senderEmail: string | null;
  message?: string | null;
  url: string;
  pdf?: { filename: string; contentBase64: string };
}): Promise<void> {
  const title = clip(opts.documentTitle, 90);
  const { headline, body, prefix, ctaLabel } = {
    request: {
      headline: "Please review and sign",
      body: `Hi ${opts.signerName}, ${opts.senderName} sent you this document to sign. You can read it and sign it on your phone or computer, with no account needed.`,
      prefix: "Please sign",
      ctaLabel: "Review and sign",
    },
    reminder: {
      headline: "A reminder to sign",
      body: `Hi ${opts.signerName}, this document from ${opts.senderName} is still waiting for your signature. You can sign it on your phone or computer, with no account needed.`,
      prefix: "Reminder to sign",
      ctaLabel: "Review and sign",
    },
    completed: {
      headline: "Everyone has signed",
      body: `Hi ${opts.signerName}, the document is signed by everyone. ${opts.pdf ? "Your copy is attached, and you" : "You"} can also open it from the link below.`,
      prefix: "Signed",
      ctaLabel: "Open signed copy",
    },
    declined: {
      headline: `${opts.signerName} declined to sign`,
      body: "The request is closed. You can change the document and send it again.",
      prefix: "Declined",
      ctaLabel: "Open the document",
    },
  }[opts.kind];
  const element = React.createElement(SignatureRequestEmail, {
    siteName: "Everlumen",
    siteUrl: "https://everlumen.co",
    headline,
    documentTitle: title,
    projectName: opts.projectName,
    senderName: opts.senderName,
    body,
    message: opts.message ?? null,
    url: opts.url,
    ctaLabel,
  });
  await sendEmail({
    to: opts.to,
    subject: `${prefix}: ${title}`,
    html: await render(element),
    text: await render(element, { plainText: true }),
    fromName: `${clip(opts.senderName, 40)} (via Everlumen)`,
    replyTo: opts.senderEmail ?? undefined,
    attachments: opts.pdf ? [opts.pdf] : undefined,
  });
}
