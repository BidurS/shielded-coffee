/**
 * Characters at each end of a Pay Address that make up its fingerprint. Not six: the first byte is
 * a key prefix (0x02/0x03), so the first six characters carry only about 30 bits, and the two ends
 * can be ground separately (one key moves the start, the last key the end), so 6 + 6 costs about
 * 2^35 work, a GPU-hour. With ten, the end alone is about 2^58 (58^10) and the start about 2^53,
 * far past a look-alike made to order. Comparing the whole address is still the only full check.
 * A file of its own so code in the entry chunk can use it without the AnomaPay helpers.
 */
export const FINGERPRINT_CHARS = 10;
