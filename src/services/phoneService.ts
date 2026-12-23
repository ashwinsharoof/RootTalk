import {
  linkWithPhoneNumber,
  PhoneAuthProvider,
  RecaptchaVerifier,
  updatePhoneNumber,
  type ConfirmationResult,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type {
  Contact,
  PhoneDirectoryEntry,
  UserProfile,
} from '../types/chat';
import {
  DEFAULT_COUNTRY_CODE,
  extractCountryCodeFromE164,
  isValidPhoneE164,
  normalizePhoneToE164,
  supportsContactPickerApi,
  toPhoneKey,
  type RawPhoneBookEntry,
} from '../utils/phone';
import { DISPLAY_NAME_MAX_LEN, isValidUniqueId } from '../utils/userId';
import { addSavedContact } from './chatService';

const MAX_LOOKUP_NUMBERS_PER_SYNC = 50;
const LOOKUP_CHUNK_SIZE = 10;

/** Set to true once Firebase Blaze / SMS verification is enabled and desired. */
export const SMS_VERIFICATION_ENABLED = false;

/**
 * Directly links/updates a user's phone number on users/{uid} and phoneDirectory/{phoneKey}
 * without sending a paid SMS OTP (used while SMS_VERIFICATION_ENABLED is false).
 */
export async function savePhoneNumberWithoutSms(
  profile: UserProfile,
  rawPhone: string,
  countryCode = DEFAULT_COUNTRY_CODE,
): Promise<UserProfile> {
  const normalized = normalizePhoneToE164(rawPhone, countryCode);
  if (!normalized) {
    throw new Error('Enter a valid mobile number (e.g. 98765 43210).');
  }

  const newPhoneKey = toPhoneKey(normalized);
  const oldPhoneKey =
    profile.phoneNumber && profile.phoneNumber !== normalized
      ? toPhoneKey(profile.phoneNumber)
      : null;

  const cleanName = (profile.displayName || 'User').slice(0, DISPLAY_NAME_MAX_LEN);
  const path = `phoneDirectory/${newPhoneKey}`;

  try {
    const existingNew = await getDoc(doc(db, 'phoneDirectory', newPhoneKey));
    if (existingNew.exists()) {
      const existingOwner = (existingNew.data() as PhoneDirectoryEntry).uid;
      if (existingOwner !== profile.uid) {
        throw new Error('This phone number is already linked to another RootTalk account.');
      }
    }

    const batch = writeBatch(db);
    const dirPayload: Record<string, unknown> = {
      uid: profile.uid,
      phoneNumber: normalized,
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    };
    if (isValidUniqueId(profile.uniqueId)) {
      dirPayload.uniqueId = profile.uniqueId;
    }

    if (existingNew.exists()) {
      batch.update(doc(db, 'phoneDirectory', newPhoneKey), {
        displayName: cleanName,
        ...(isValidUniqueId(profile.uniqueId) ? { uniqueId: profile.uniqueId } : {}),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(doc(db, 'phoneDirectory', newPhoneKey), dirPayload);
    }

    batch.update(doc(db, 'users', profile.uid), {
      phoneNumber: normalized,
      updatedAt: serverTimestamp(),
    });

    if (oldPhoneKey) {
      const oldSnap = await getDoc(doc(db, 'phoneDirectory', oldPhoneKey));
      if (oldSnap.exists() && (oldSnap.data() as PhoneDirectoryEntry).uid === profile.uid) {
        batch.delete(doc(db, 'phoneDirectory', oldPhoneKey));
      }
    }

    await batch.commit();
    return {
      ...profile,
      phoneNumber: normalized,
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('already linked')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

let activeRecaptchaVerifier: RecaptchaVerifier | null = null;
let activeRecaptchaContainer: string | null = null;

export function clearRecaptchaVerifier(): void {
  if (activeRecaptchaVerifier) {
    try {
      activeRecaptchaVerifier.clear();
    } catch {
      // Already destroyed
    }
    activeRecaptchaVerifier = null;
    activeRecaptchaContainer = null;
  }
}

export function mapPhoneAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Phone verification is not enabled yet in Firebase Console. Go to Authentication -> Sign-in method -> enable Phone, then try again.';
    case 'auth/invalid-phone-number':
      return 'Please enter a valid mobile number with country code (e.g. +91 98765 43210).';
    case 'auth/credential-already-in-use':
    case 'auth/account-exists-with-different-credential':
      return 'This phone number is already verified on another RootTalk account.';
    case 'auth/invalid-verification-code':
      return 'That 6-digit verification code is incorrect. Please check your SMS and try again.';
    case 'auth/code-expired':
      return 'Verification code expired. Request a new SMS code.';
    case 'auth/too-many-requests':
      return 'Too many verification attempts right now. Please wait a few minutes and try again.';
    case 'auth/quota-exceeded':
      return 'SMS verification quota has been reached for today. Try again later or add test phone numbers in Firebase Console.';
    case 'auth/captcha-check-failed':
      return 'reCAPTCHA check failed. Please complete the check and try again.';
    case 'auth/missing-phone-number':
      return 'Enter your mobile number first.';
    default:
      return err instanceof Error ? err.message : 'Phone verification failed.';
  }
}

export interface SendOtpOutcome {
  alreadyVerifiedOnAuth: boolean;
  confirmationResult?: ConfirmationResult;
  verificationId?: string;
}

/**
 * Persists an already Firebase-Auth-verified phone number onto users/{uid} and phoneDirectory/{phoneKey}.
 */
export async function syncVerifiedPhoneToProfile(
  profile: UserProfile,
  verifiedPhoneE164: string,
): Promise<UserProfile> {
  if (!isValidPhoneE164(verifiedPhoneE164)) {
    throw new Error('Verified phone number is not in valid E.164 format.');
  }

  const user = auth.currentUser;
  if (!user || user.uid !== profile.uid) {
    throw new Error('Please sign in again to save your verified phone number.');
  }

  await user.getIdToken(true);
  if (user.phoneNumber !== verifiedPhoneE164) {
    throw new Error(
      'This phone number does not match the verified number on your account.',
    );
  }

  const newPhoneKey = toPhoneKey(verifiedPhoneE164);
  const oldPhoneKey =
    profile.phoneNumber && profile.phoneNumber !== verifiedPhoneE164
      ? toPhoneKey(profile.phoneNumber)
      : null;

  const cleanName = (profile.displayName || 'User').slice(0, DISPLAY_NAME_MAX_LEN);
  const path = `phoneDirectory/${newPhoneKey}`;

  try {
    const existingNew = await getDoc(doc(db, 'phoneDirectory', newPhoneKey));
    if (existingNew.exists()) {
      const existingOwner = (existingNew.data() as PhoneDirectoryEntry).uid;
      if (existingOwner !== profile.uid) {
        throw new Error('This phone number is already linked to another user.');
      }
    }

    const batch = writeBatch(db);
    const dirPayload: Record<string, unknown> = {
      uid: profile.uid,
      phoneNumber: verifiedPhoneE164,
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    };
    if (isValidUniqueId(profile.uniqueId)) {
      dirPayload.uniqueId = profile.uniqueId;
    }

    batch.set(doc(db, 'phoneDirectory', newPhoneKey), dirPayload);
    batch.update(doc(db, 'users', profile.uid), {
      phoneNumber: verifiedPhoneE164,
      updatedAt: serverTimestamp(),
    });

    if (oldPhoneKey) {
      const oldSnap = await getDoc(doc(db, 'phoneDirectory', oldPhoneKey));
      if (oldSnap.exists() && (oldSnap.data() as PhoneDirectoryEntry).uid === profile.uid) {
        batch.delete(doc(db, 'phoneDirectory', oldPhoneKey));
      }
    }

    await batch.commit();
    return {
      ...profile,
      phoneNumber: verifiedPhoneE164,
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('already linked')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Initiates real Firebase Phone Auth verification via SMS OTP to link/change the user's phone number.
 */
export async function sendPhoneLinkOtp(
  phoneE164: string,
  recaptchaContainerId: string,
): Promise<SendOtpOutcome> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in first.');
  }
  if (!isValidPhoneE164(phoneE164)) {
    throw new Error('Enter a valid phone number with country code.');
  }

  // If this exact phone number is already verified on Firebase Auth, skip re-sending SMS
  if (user.phoneNumber === phoneE164) {
    return { alreadyVerifiedOnAuth: true };
  }

  clearRecaptchaVerifier();
  const verifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
    size: 'normal',
  });
  activeRecaptchaVerifier = verifier;
  activeRecaptchaContainer = recaptchaContainerId;

  const isAlreadyLinked = user.providerData.some(
    (p) => p.providerId === 'phone',
  );

  try {
    if (isAlreadyLinked) {
      // Changing an already-linked phone number uses PhoneAuthProvider.verifyPhoneNumber + updatePhoneNumber
      const phoneAuthProvider = new PhoneAuthProvider(auth);
      const verificationId = await phoneAuthProvider.verifyPhoneNumber(
        phoneE164,
        verifier,
      );
      return { alreadyVerifiedOnAuth: false, verificationId };
    }

    const confirmationResult = await linkWithPhoneNumber(
      user,
      phoneE164,
      verifier,
    );
    return { alreadyVerifiedOnAuth: false, confirmationResult };
  } catch (err) {
    clearRecaptchaVerifier();
    throw new Error(mapPhoneAuthError(err));
  }
}

export async function confirmPhoneLinkOtp(
  profile: UserProfile,
  phoneE164: string,
  otpCode: string,
  outcome: SendOtpOutcome,
): Promise<UserProfile> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in again.');
  }
  const cleanCode = otpCode.replace(/\D/g, '');
  if (cleanCode.length !== 6) {
    throw new Error('Enter the 6-digit SMS verification code.');
  }

  try {
    if (outcome.confirmationResult) {
      await outcome.confirmationResult.confirm(cleanCode);
    } else if (outcome.verificationId) {
      const credential = PhoneAuthProvider.credential(
        outcome.verificationId,
        cleanCode,
      );
      await updatePhoneNumber(user, credential);
    } else {
      throw new Error('Verification session expired. Request a new code.');
    }

    clearRecaptchaVerifier();
    return await syncVerifiedPhoneToProfile(profile, phoneE164);
  } catch (err) {
    throw new Error(mapPhoneAuthError(err));
  }
}

export function getActiveRecaptchaContainer(): string | null {
  return activeRecaptchaContainer;
}

export async function lookupUserByPhone(
  rawPhone: string,
  defaultCountryCode = DEFAULT_COUNTRY_CODE,
): Promise<PhoneDirectoryEntry | null> {
  const normalized = normalizePhoneToE164(rawPhone, defaultCountryCode);
  if (!normalized) {
    throw new Error('Enter a valid phone number (e.g. 9876543210 or +91 98765 43210).');
  }

  const phoneKey = toPhoneKey(normalized);
  const path = `phoneDirectory/${phoneKey}`;
  try {
    const snap = await getDoc(doc(db, 'phoneDirectory', phoneKey));
    if (!snap.exists()) return null;
    return snap.data() as PhoneDirectoryEntry;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export interface ContactSyncResult {
  scannedCount: number;
  totalProvided: number;
  addedContacts: Contact[];
  alreadySavedCount: number;
  truncated: boolean;
}

/**
 * Matches raw phone book entries against RootTalk's exact-match phoneDirectory
 * and saves newly discovered friends directly to users/{ownerUid}/contacts.
 */
export async function matchAndSavePhoneContacts(
  ownerProfile: UserProfile,
  rawEntries: RawPhoneBookEntry[],
  existingContactUids: Set<string>,
): Promise<ContactSyncResult> {
  const defaultCC = extractCountryCodeFromE164(ownerProfile.phoneNumber);
  const uniqueByE164 = new Map<string, string>();

  for (const entry of rawEntries) {
    const e164 = normalizePhoneToE164(entry.phone, defaultCC);
    if (!e164) continue;
    if (ownerProfile.phoneNumber && e164 === ownerProfile.phoneNumber) continue;
    if (!uniqueByE164.has(e164)) {
      uniqueByE164.set(e164, entry.name.trim());
    }
  }

  const allEntries = Array.from(uniqueByE164.entries());
  const truncated = allEntries.length > MAX_LOOKUP_NUMBERS_PER_SYNC;
  const toScan = allEntries.slice(0, MAX_LOOKUP_NUMBERS_PER_SYNC);

  const addedContacts: Contact[] = [];
  let alreadySavedCount = 0;

  for (let i = 0; i < toScan.length; i += LOOKUP_CHUNK_SIZE) {
    const chunk = toScan.slice(i, i + LOOKUP_CHUNK_SIZE);
    const results = await Promise.all(
      chunk.map(async ([e164, bookName]) => {
        try {
          const snap = await getDoc(doc(db, 'phoneDirectory', toPhoneKey(e164)));
          if (!snap.exists()) return null;
          return {
            entry: snap.data() as PhoneDirectoryEntry,
            bookName,
          };
        } catch {
          return null;
        }
      }),
    );

    for (const match of results) {
      if (!match) continue;
      if (match.entry.uid === ownerProfile.uid) continue;
      if (existingContactUids.has(match.entry.uid)) {
        alreadySavedCount += 1;
        continue;
      }

      try {
        const nickname =
          match.bookName && match.bookName !== match.entry.phoneNumber
            ? match.bookName
            : match.entry.displayName;
        const saved = await addSavedContact(
          ownerProfile.uid,
          {
            uid: match.entry.uid,
            uniqueId: match.entry.uniqueId,
            phoneNumber: match.entry.phoneNumber,
            displayName: match.entry.displayName,
          },
          nickname,
        );
        existingContactUids.add(saved.contactUid);
        addedContacts.push(saved);
      } catch {
        // Continue syncing remaining matched friends
      }
    }
  }

  return {
    scannedCount: toScan.length,
    totalProvided: allEntries.length,
    addedContacts,
    alreadySavedCount,
    truncated,
  };
}

interface NavigatorContactsApi {
  select: (
    properties: Array<'name' | 'tel'>,
    options?: { multiple?: boolean },
  ) => Promise<Array<{ name?: string[]; tel?: string[] }>>;
}

/**
 * Uses the browser Contact Picker API (Android Chrome / Edge) to fetch saved phone contacts
 * and automatically add any matching RootTalk users.
 */
export async function selectAndSyncDeviceContacts(
  ownerProfile: UserProfile,
  existingContactUids: Set<string>,
): Promise<ContactSyncResult | null> {
  if (!supportsContactPickerApi()) {
    throw new Error(
      'Direct phonebook access is supported on Android Chrome/Edge. On desktop or iPhone, export contacts as a .vcf file or search by phone number.',
    );
  }

  const contactsApi = (navigator as Navigator & { contacts?: NavigatorContactsApi })
    .contacts;
  if (!contactsApi) {
    throw new Error('Contact Picker is unavailable in this browser.');
  }

  let picked: Array<{ name?: string[]; tel?: string[] }> = [];
  try {
    picked = await contactsApi.select(['name', 'tel'], { multiple: true });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return null;
    }
    throw new Error('Could not read device contacts.');
  }

  if (!picked || picked.length === 0) {
    return null;
  }

  const rawEntries: RawPhoneBookEntry[] = [];
  for (const person of picked) {
    const label = person.name?.[0]?.trim() ?? '';
    for (const tel of person.tel ?? []) {
      if (tel.trim()) {
        rawEntries.push({ name: label || tel, phone: tel });
      }
    }
  }

  return await matchAndSavePhoneContacts(
    ownerProfile,
    rawEntries,
    existingContactUids,
  );
}
