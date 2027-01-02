import { memo } from "react";

/**
 * A PDF's pages with its boxes on top, as `pdfSheetHtml` wrote them. Kept from
 * being redrawn, because signing puts the answers into it by hand.
 */
export const PdfSheet = memo(function PdfSheet({ html }: { html: string }) {
  return <div className="pdf-sheet" dangerouslySetInnerHTML={{ __html: html }} />;
});
