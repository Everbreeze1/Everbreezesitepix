import { randomUUID } from "expo-crypto";
import type { PageSigning } from "@everlumen/shared";
import { AI_TIMEOUT_MS } from "@everlumen/api-client";
import { api } from "@/lib/api";

/** Sending a document to be signed, from the phone. The website's twin is SendForSignature.tsx. */

export type PageSigningState = { available: boolean; signing: PageSigning | null };
export type SignerDraft = { role: string; name: string; email: string };

export async function getPageSigning(pageId: string): Promise<PageSigningState> {
  const result = await api.rpc<Partial<PageSigningState>>("getPageSigning", { pageId });
  return { available: result?.available ?? false, signing: result?.signing ?? null };
}

export async function sendForSignature(args: {
  pageId: string;
  signers: SignerDraft[];
  message?: string;
}): Promise<void> {
  await api.rpc(
    "sendForSignature",
    {
      pageId: args.pageId,
      signers: args.signers,
      ...(args.message ? { message: args.message } : {}),
    },
    // Sent twice would be two emails to a customer.
    { idempotencyKey: randomUUID() },
  );
}

export async function remindSigner(signingId: string): Promise<void> {
  await api.rpc("remindSigner", { signingId });
}

export async function cancelSigning(signingId: string): Promise<void> {
  await api.rpc("cancelSigning", { signingId });
}

type RenderedPdf = { pdfBase64: string; filename: string };

export async function getSignedPdf(signingId: string): Promise<RenderedPdf> {
  return api.rpc<RenderedPdf>("getSignedPdf", { signingId }, { timeoutMs: AI_TIMEOUT_MS });
}

/** The PDF with whatever is filled in on it so far. */
export async function renderPdf(pageId: string): Promise<RenderedPdf> {
  return api.rpc<RenderedPdf>(
    "generatePagePdf",
    { pageId },
    { idempotencyKey: randomUUID(), timeoutMs: AI_TIMEOUT_MS },
  );
}
