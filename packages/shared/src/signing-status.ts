/** How a document sent for signature is getting on, in the same words on the website and in the app. */

export interface PageSigner {
  id: string;
  role: string;
  name: string;
  email: string;
  status: "waiting" | "sent" | "viewed" | "signed" | "declined";
  sentAt: string | null;
  viewedAt: string | null;
  signedAt: string | null;
  declineReason: string | null;
}

export interface PageSigning {
  id: string;
  status: "out" | "completed" | "declined" | "cancelled";
  sentAt: string;
  completedAt: string | null;
  signers: PageSigner[];
}

/** Where a document in a list stands. */
export interface ListedSigning {
  status: "out" | "completed" | "declined";
  /** The role it waits on: "Customer". */
  waitingFor: string | null;
}

/** Out for signature, or signed: nothing in it can be changed. */
export function isSigningLocked(signing: PageSigning | null | undefined): boolean {
  return signing?.status === "out" || signing?.status === "completed";
}

/** Whoever it is waiting on now. */
export function signerWithTurn(signing: PageSigning): PageSigner | null {
  if (signing.status !== "out") return null;
  return signing.signers.find((s) => s.status !== "signed") ?? null;
}

export function signingHeading(signing: PageSigning): string {
  if (signing.status === "completed") return "Signed by everyone";
  if (signing.status === "declined") {
    return "Declined. You can change the document and send it again.";
  }
  const turn = signerWithTurn(signing);
  return turn
    ? `Waiting for ${turn.name} to sign`
    : "Everyone has signed. Finishing the signed copy.";
}

const day = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function signerLine(s: PageSigner, turn: boolean): string {
  if (s.status === "signed" && s.signedAt) return `Signed ${day(s.signedAt)}`;
  if (s.status === "declined") return s.declineReason ? `Declined: ${s.declineReason}` : "Declined";
  if (s.status === "viewed" && s.viewedAt) return `Opened ${day(s.viewedAt)}, not signed yet`;
  if (s.status === "sent" && s.sentAt) return `Emailed ${day(s.sentAt)}, not opened yet`;
  return turn ? "The email did not go out. Press Remind to send it." : "Waiting for their turn";
}

/** The chip on a document's row. */
export function signingChip(signing: ListedSigning): string {
  if (signing.status === "completed") return "Signed";
  if (signing.status === "declined") return "Declined";
  return `Waiting for ${signing.waitingFor?.toLowerCase() ?? "signature"}`;
}
