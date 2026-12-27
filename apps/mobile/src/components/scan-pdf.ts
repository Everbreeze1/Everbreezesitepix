import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { jpegsToPdfBytes, toBase64 } from "./scan-pdf-bytes";
import { SCAN_MAX_SIDE } from "./scan-warp";

/**
 * Read photos from disk and return them as one PDF, in order, as base64.
 *
 * Re-encoded to JPEG first. A PDF ignores EXIF, so a camera file that relies
 * on an orientation tag would come out sideways; the manipulator bakes the
 * rotation into the pixels, and turns a HEIC from the library into a JPEG.
 */
export async function jpegFilesToPdfBase64(uris: string[]): Promise<string> {
  const jpegs: Uint8Array[] = [];
  // One at a time: a long scan's pages all decoded at once is a lot of memory.
  for (const uri of uris) {
    const loaded = await ImageManipulator.manipulate(uri).renderAsync();
    // Sharp enough to print, and a long document still uploads from a job site.
    const context = ImageManipulator.manipulate(loaded);
    if (Math.max(loaded.width, loaded.height) > SCAN_MAX_SIDE) {
      context.resize(
        loaded.width >= loaded.height ? { width: SCAN_MAX_SIDE } : { height: SCAN_MAX_SIDE },
      );
    }
    const rendered = await context.renderAsync();
    const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
    jpegs.push(new Uint8Array(await new File(saved.uri).arrayBuffer()));
  }
  return toBase64(jpegsToPdfBytes(jpegs));
}
