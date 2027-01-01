import * as React from "react";

import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Link,
  Preview,
  Section,
  Text,
} from "@react-email/components";

interface SignatureRequestEmailProps {
  siteName: string;
  siteUrl: string;
  /** "Please sign: Change order", "Signed: Change order". */
  headline: string;
  documentTitle: string;
  projectName?: string | null;
  /** The contractor's company, or the sender's own name. */
  senderName: string;
  body: string;
  /** The sender's own note, quoted. */
  message?: string | null;
  url: string;
  ctaLabel: string;
}

/**
 * Everything a signer is sent: the request, a reminder, and the finished copy.
 * As plain as the other person-to-person mail here, for the reasons in
 * invite.tsx.
 */
export const SignatureRequestEmail = ({
  siteName,
  siteUrl,
  headline,
  documentTitle,
  projectName,
  senderName,
  body,
  message,
  url,
  ctaLabel,
}: SignatureRequestEmailProps) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>{`${headline} from ${senderName}`}</Preview>
    <Body style={main}>
      <Container style={outer}>
        <Text style={wordmark}>{senderName}</Text>
        <Heading style={h1}>{headline}</Heading>
        <Text style={title}>{documentTitle}</Text>
        {projectName ? <Text style={meta}>Project: {projectName}</Text> : null}
        <Text style={text}>{body}</Text>
        {message ? <Text style={quote}>{message}</Text> : null}
        <Section style={{ margin: "0 0 24px" }}>
          <Button style={button} href={url}>
            {ctaLabel}
          </Button>
        </Section>
        <Text style={small}>Or paste this link into your browser:</Text>
        <Text style={{ ...small, wordBreak: "break-all" as const }}>
          <Link href={url} style={{ color: "#1f5fa8", textDecoration: "underline" }}>
            {url}
          </Link>
        </Text>
        <Hr style={{ borderColor: "#e4e9f0", margin: "24px 0 14px" }} />
        <Text style={footer}>
          This link is private to you, so please do not forward it. Sent for {senderName} by{" "}
          {siteName}.{" "}
          <Link href={siteUrl} style={{ color: "#8b95a5", textDecoration: "underline" }}>
            {siteUrl.replace(/^https?:\/\//, "")}
          </Link>
        </Text>
      </Container>
    </Body>
  </Html>
);

export default SignatureRequestEmail;

const NAVY = "#101929";
const main = {
  backgroundColor: "#ffffff",
  fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
  padding: "24px 0",
  margin: 0,
};
const outer = { maxWidth: "520px", margin: "0 auto", padding: "0 20px" };
const wordmark = {
  margin: "0 0 28px",
  fontSize: "13px",
  fontWeight: 600 as const,
  color: "#8b95a5",
};
const h1 = {
  fontSize: "20px",
  fontWeight: 700 as const,
  color: NAVY,
  lineHeight: "1.3",
  margin: "0 0 10px",
};
const title = { fontSize: "17px", fontWeight: 600 as const, color: NAVY, margin: "0 0 4px" };
const meta = { fontSize: "13px", color: "#6b7686", margin: "0 0 16px" };
const text = { fontSize: "15px", color: "#3d4756", lineHeight: "1.6", margin: "0 0 20px" };
const quote = {
  ...text,
  paddingLeft: "14px",
  borderLeft: "3px solid #e4e9f0",
  whiteSpace: "pre-wrap" as const,
};
const button = {
  backgroundColor: NAVY,
  color: "#ffffff",
  fontSize: "15px",
  fontWeight: 600 as const,
  borderRadius: "6px",
  padding: "12px 22px",
  textDecoration: "none",
  display: "inline-block",
};
const small = { fontSize: "13px", color: "#6b7686", margin: "0 0 6px" };
const footer = { fontSize: "12px", color: "#8b95a5", lineHeight: "1.6", margin: 0 };
