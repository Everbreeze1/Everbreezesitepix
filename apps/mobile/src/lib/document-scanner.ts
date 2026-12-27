import { requireOptionalNativeModule } from "expo";

/**
 * The phone's own document scanner and text reader (`modules/everlumen-scan`):
 * Apple's document camera on iPhone, Google's document scanner on Android.
 *
 * Optional, because a JavaScript update can land on an installed build made
 * before the native half existed. Those builds, and phones without a scanner,
 * keep the camera's own page capture with its corner step.
 */

export type ScannedPage = { uri: string; width: number; height: number };

export type ScanResult = {
  status: "scanned" | "cancelled" | "unsupported";
  pages: ScannedPage[];
};

type NativeScan = {
  scanDocument(): Promise<ScanResult>;
  recognizeText(uri: string): Promise<string>;
};

const native = requireOptionalNativeModule<NativeScan>("EverlumenScan");

export const hasDocumentScanner = native !== null;

export async function scanDocument(): Promise<ScanResult> {
  if (!native) return { status: "unsupported", pages: [] };
  return native.scanDocument();
}

/** The words on a page, read on the phone. Null when this build cannot read. */
export async function readPageText(uri: string): Promise<string | null> {
  if (!native) return null;
  return (await native.recognizeText(uri)).trim();
}
