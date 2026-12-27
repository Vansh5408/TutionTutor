const EMAIL_REGEX = /(?:mailto:)?[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi;
const PHONE_REGEX = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,5}\)?[\s.-]?){1,4}\d{3,5}[\s.-]?\d{4}/g;
const URL_REGEX =
  /https?:\/\/[^\s]+|www\.[^\s]+|\b(?:wa\.me|t\.me|telegram\.me|zoom\.us|meet\.google\.com|discord\.gg|bit\.ly)\/[^\s]+/gi;

/**
 * Masks personal contact info (email, phone, external URLs) before a booking
 * is confirmed/paid, preventing off-platform leakage and student contact scraping.
 */
export function maskContactDetails(
  input: string,
  allowContactSharing: boolean,
): { sanitized: string; wasMasked: boolean } {
  if (allowContactSharing || !input) {
    return { sanitized: input, wasMasked: false };
  }

  let wasMasked = false;
  let result = input.replace(EMAIL_REGEX, () => {
    wasMasked = true;
    return '[email hidden until booking confirmed]';
  });
  result = result.replace(URL_REGEX, () => {
    wasMasked = true;
    return '[link hidden until booking confirmed]';
  });
  result = result.replace(PHONE_REGEX, (match) => {
    const trimmed = match.trim();
    // Avoid masking ISO calendar dates such as 2026-12-27
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return match;
    }
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length >= 7 && digits.length <= 15) {
      wasMasked = true;
      return '[phone hidden until booking confirmed]';
    }
    return match;
  });

  return { sanitized: result, wasMasked };
}
