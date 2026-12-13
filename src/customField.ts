/**
 * Optional label/value pairs a sale carries to the terminal, which prints
 * them on the receipt in the order given. Sale only, and not over app to app.
 */
export type EcrCustomField = { label: string; value: string };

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
