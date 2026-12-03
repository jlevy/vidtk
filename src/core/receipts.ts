/**
 * The kinds of receipt vidtk writes beside a video it delivered (`<video>.json`): a
 * terminal render's and a GUI render's. They are listed once so that a reader of any
 * delivery takes every kind: `prepare` publishes a delivery whose receipt has one of
 * them, and each writer types its `kind` from this list, so a renderer with a new kind
 * adds it here or does not compile.
 */
export const DELIVERY_RECEIPT_KINDS = ['vidtk.render', 'vidtk.gui-render'] as const;
export type DeliveryReceiptKind = (typeof DELIVERY_RECEIPT_KINDS)[number];
