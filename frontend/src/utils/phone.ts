// Ethiopian phone formats: 09XXXXXXXX, 07XXXXXXXX, +2519XXXXXXXX, +2517XXXXXXXX.
export const ET_PHONE_REGEX = /^(\+251|0)?[79]\d{8}$/;

export const isValidPhone = (value: string): boolean => {
  const trimmed = value.trim();
  return trimmed === '' || ET_PHONE_REGEX.test(trimmed);
};
