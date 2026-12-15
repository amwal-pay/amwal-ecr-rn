/**
 * How long the terminal keeps a transaction's result screen up before it puts
 * it away and goes back to its idle screen.
 *
 * Passed as `receiptTimeout` (whole seconds) to `sale`, `voidTransaction`,
 * `refund`, `run` and `settlement`, over every transport. One value for
 * whichever screen the operation ends on: approved, declined, or the
 * settlement summary. Left out, the terminal keeps its default.
 *
 * Checked before anything is sent: anything but a whole number from
 * {@link ECR_MIN_RECEIPT_TIMEOUT_SECONDS} to
 * {@link ECR_MAX_RECEIPT_TIMEOUT_SECONDS} throws a `TypeError`. A terminal that
 * receives one anyway answers response code `30` and starts nothing. Sent as a
 * JSON number and covered by the request's signature.
 */
export const ECR_MIN_RECEIPT_TIMEOUT_SECONDS = 1;
export const ECR_MAX_RECEIPT_TIMEOUT_SECONDS = 60;
/** What the terminal uses when the request does not say. */
export const ECR_DEFAULT_RECEIPT_TIMEOUT_SECONDS = 15;

/** The value to send, or `undefined` to send nothing. */
export function requireReceiptTimeout(value: unknown): number | undefined {
  if (value == null) return undefined;
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < ECR_MIN_RECEIPT_TIMEOUT_SECONDS ||
    value > ECR_MAX_RECEIPT_TIMEOUT_SECONDS
  ) {
    throw new TypeError(
      `receiptTimeout: must be a whole number of seconds from ` +
        `${ECR_MIN_RECEIPT_TIMEOUT_SECONDS} to ${ECR_MAX_RECEIPT_TIMEOUT_SECONDS}`
    );
  }
  return value;
}
