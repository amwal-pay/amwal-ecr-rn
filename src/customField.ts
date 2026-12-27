/**
 * Where the terminal shows a sale's custom fields. One setting for all the
 * fields of the sale, passed as `printAt` next to `customFields`.
 *
 * - `CardScreen` (1): under the amount on the card-reading screen only.
 * - `Receipt` (2): on the receipt only.
 * - `Both` (3): on the card-reading screen and the receipt.
 *
 * Leave `printAt` out to use the terminal's default, the card screen (1).
 */
export const EcrPrintAt = {
  CardScreen: 1,
  Receipt: 2,
  Both: 3,
} as const;

export type EcrPrintAt = (typeof EcrPrintAt)[keyof typeof EcrPrintAt];

/**
 * Optional label/value pairs a sale carries to the terminal, which shows them
 * in the order given: under the amount on the card-reading screen, on the
 * receipt, or both, as the sale's `printAt` says (card screen when left out).
 * Sale only, and not over app to app.
 */
export type EcrCustomField = { label: string; value: string };

/** The `printAt` to send, or `undefined` to send nothing (terminal default). */
export function requirePrintAt(value: unknown): EcrPrintAt | undefined {
  if (value == null) return undefined;
  if (value !== 1 && value !== 2 && value !== 3) {
    throw new TypeError(
      'printAt: must be 1 (card screen), 2 (receipt), or 3 (both)'
    );
  }
  return value;
}

/** At most this many fields on one sale. */
export const ECR_MAX_CUSTOM_FIELDS = 10;
/** A label is 1 to 50 characters (UTF-16 code units) after trimming. */
export const ECR_MAX_CUSTOM_FIELD_LABEL_LENGTH = 50;
/** A value is 0 to 250 characters (UTF-16 code units). */
export const ECR_MAX_CUSTOM_FIELD_VALUE_LENGTH = 250;

/** The same limits as one object. */
export const EcrCustomFieldLimits = {
  maxFields: ECR_MAX_CUSTOM_FIELDS,
  maxLabelLength: ECR_MAX_CUSTOM_FIELD_LABEL_LENGTH,
  maxValueLength: ECR_MAX_CUSTOM_FIELD_VALUE_LENGTH,
} as const;
