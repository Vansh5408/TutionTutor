const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const PHONE_REGEX = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3,5}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{4}/g;
const URL_REGEX = /https?:\/\/[^\s]+|www\.[^\s]+/gi;

/**
 * Masks personal contact info (email, phone, external URLs) before a booking
 * is confirmed/paid, preventing off-platform leakage and student contact scraping.
 */
export function maskContactDetails(
  input: string,
  allowContactSharing: boolean,
): { sanitized: string; wasMasked: boolean } {
  if (allowContactSharing) {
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
    const digits = match.replace(/\D/g, '');
    if (digits.length >= 7) {
      wasMasked = true;
      return '[phone hidden until booking confirmed]';
    }
    return match;
  });

  return { sanitized: result, wasMasked };
}
