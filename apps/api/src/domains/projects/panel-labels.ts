/**
 * The "Client: Fedex" rows inside a generated document's shaded panels.
 *
 * These used to be `<span class="panel-label">Client</span>Fedex`, with the gap
 * between the two supplied by CSS. The document editor keeps no classes on a
 * span, so it dropped the label's and the row read "ClientFedex" there, and
 * again everywhere else once that was saved. The separator is real text now.
 */
export function panelRowHtml(labelHtml: string, valueHtml: string): string {
  return `<p><strong>${labelHtml}:</strong> ${valueHtml}</p>`;
}

/** Rewrites the old form on read, so reports made before the change are readable too. */
export function repairPanelLabels(html: string): string {
  return html.replace(
    /<span class="panel-label">([^<]*?):?<\/span>\s*/g,
    (_, label: string) => `<strong>${label}:</strong> `,
  );
}
