export const E164_PHONE_REGEX = /^\+[1-9][0-9]{6,14}$/;
export const DEFAULT_COUNTRY_CODE = '+91';

export interface CountryCodeOption {
  code: string;
  label: string;
}

export const COUNTRY_CODES: CountryCodeOption[] = [
  { code: '+91', label: 'India (+91)' },
  { code: '+1', label: 'US / Canada (+1)' },
  { code: '+44', label: 'UK (+44)' },
  { code: '+971', label: 'UAE (+971)' },
  { code: '+65', label: 'Singapore (+65)' },
  { code: '+60', label: 'Malaysia (+60)' },
  { code: '+61', label: 'Australia (+61)' },
  { code: '+49', label: 'Germany (+49)' },
  { code: '+33', label: 'France (+33)' },
  { code: '+81', label: 'Japan (+81)' },
  { code: '+966', label: 'Saudi Arabia (+966)' },
];

export function isValidPhoneE164(phone: string): boolean {
  return E164_PHONE_REGEX.test(phone.trim());
}

/**
 * Normalizes a local or international phone string into strict E.164 format (+<digits>).
 * Returns null if the number cannot form a valid E.164 phone number.
 */
export function normalizePhoneToE164(
  raw: string,
  defaultCountryCode = DEFAULT_COUNTRY_CODE,
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Strip spaces, dashes, brackets, dots, and non-breaking spaces
  let cleaned = trimmed.replace(/[\s\-().\u00A0]/g, '');

  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  }

  if (cleaned.startsWith('+')) {
    const candidate = `+${cleaned.slice(1).replace(/\D/g, '')}`;
    return isValidPhoneE164(candidate) ? candidate : null;
  }

  const digits = cleaned.replace(/\D/g, '');
  if (!digits) return null;

  const ccDigits = defaultCountryCode.replace(/\D/g, '') || '91';

  // Common Indian/UK/EU trunk prefix: 09876543210 -> +919876543210
  if (digits.startsWith('0') && digits.length >= 9 && digits.length <= 12) {
    const candidate = `+${ccDigits}${digits.slice(1)}`;
    return isValidPhoneE164(candidate) ? candidate : null;
  }

  // Already includes country code without '+' (e.g. 919876543210)
  if (digits.length > 10 && digits.startsWith(ccDigits) && digits.length <= 15) {
    const candidate = `+${digits}`;
    return isValidPhoneE164(candidate) ? candidate : null;
  }

  // Standard local number (7–10 digits) combined with default country code
  if (digits.length >= 7 && digits.length <= 10) {
    const candidate = `+${ccDigits}${digits}`;
    return isValidPhoneE164(candidate) ? candidate : null;
  }

  // Fallback for 11–14 digit international numbers missing '+'
  if (digits.length >= 11 && digits.length <= 14) {
    const candidate = `+${digits}`;
    return isValidPhoneE164(candidate) ? candidate : null;
  }

  return null;
}

export function extractCountryCodeFromE164(e164?: string): string {
  if (!e164 || !e164.startsWith('+')) return DEFAULT_COUNTRY_CODE;
  const sorted = [...COUNTRY_CODES].sort((a, b) => b.code.length - a.code.length);
  for (const item of sorted) {
    if (e164.startsWith(item.code)) {
      return item.code;
    }
  }
  return DEFAULT_COUNTRY_CODE;
}

/** Converts E.164 (+919876543210) to Firestore phoneDirectory key (p_919876543210). */
export function toPhoneKey(e164: string): string {
  const digits = e164.replace(/\D/g, '');
  return `p_${digits}`;
}

export function formatPhoneDisplay(e164?: string): string {
  if (!e164) return '';
  if (e164.startsWith('+91') && e164.length === 13) {
    return `+91 ${e164.slice(3, 8)} ${e164.slice(8)}`;
  }
  if (e164.startsWith('+1') && e164.length === 12) {
    return `+1 (${e164.slice(2, 5)}) ${e164.slice(5, 8)}-${e164.slice(8)}`;
  }
  return e164;
}

export function supportsContactPickerApi(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof window !== 'undefined' &&
    'contacts' in navigator &&
    'ContactsManager' in window
  );
}

export interface RawPhoneBookEntry {
  name: string;
  phone: string;
}

/**
 * Parses standard .vcf (vCard) files exported from Android / iOS Contacts.
 */
export function parseVcfContacts(vcfText: string): RawPhoneBookEntry[] {
  const entries: RawPhoneBookEntry[] = [];
  const unfolded = vcfText.replace(/\r?\n[ \t]/g, '');
  const cards = unfolded.split(/BEGIN:VCARD/i).slice(1);

  for (const card of cards) {
    const fnMatch = card.match(/^FN(?:;[^:]*)?:(.+)$/im);
    const nMatch = card.match(/^N(?:;[^:]*)?:(.+)$/im);
    let name = fnMatch?.[1]?.trim() ?? '';
    if (!name && nMatch?.[1]) {
      const parts = nMatch[1]
        .split(';')
        .map((p) => p.trim())
        .filter(Boolean);
      name = parts.reverse().join(' ').trim();
    }

    const telMatches = card.matchAll(/^TEL(?:;[^:]*)?:(.+)$/gim);
    for (const m of telMatches) {
      const tel = m[1]?.trim() ?? '';
      if (tel) {
        entries.push({
          name: name || tel,
          phone: tel,
        });
      }
    }
  }

  return entries;
}

const PHONE_PROMPT_KEY_PREFIX = 'rt_phone_prompt_dismissed_';

export function getPhonePromptDismissed(uid: string): boolean {
  try {
    return localStorage.getItem(`${PHONE_PROMPT_KEY_PREFIX}${uid}`) === '1';
  } catch {
    return false;
  }
}

export function setPhonePromptDismissed(uid: string): void {
  try {
    localStorage.setItem(`${PHONE_PROMPT_KEY_PREFIX}${uid}`, '1');
  } catch {
    // Ignore storage quota errors
  }
}
