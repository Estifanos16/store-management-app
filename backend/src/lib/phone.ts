import { z } from 'zod';

// Ethiopian phone formats: 09XXXXXXXX, 07XXXXXXXX, +2519XXXXXXXX,
// +2517XXXXXXXX (also accepts the bare 9/7-prefixed national number).
export const ET_PHONE_REGEX = /^(\+251|0)?[79]\d{8}$/;

export const phoneField = z
  .string()
  .trim()
  .regex(ET_PHONE_REGEX, 'Enter a valid Ethiopian phone number (e.g. 0912345678 or +251911234567).')
  .optional();

// Profile updates allow clearing the number: empty string or null becomes null.
export const phoneUpdateField = z
  .string()
  .trim()
  .refine((v) => v === '' || ET_PHONE_REGEX.test(v), 'Enter a valid Ethiopian phone number (e.g. 0912345678 or +251911234567).')
  .nullish();

export const normalizePhone = (phone?: string | null): string | null => {
  if (!phone) return null;
  const trimmed = phone.trim();
  return trimmed === '' ? null : trimmed;
};
