export function isWholeNullLiteral(value: string) {
  return value.trim().toLowerCase() === 'null';
}

export function nullableCsvValue(value: string, _fieldLabel: string) {
  const trimmed = value.trim();
  if (trimmed === '' || isWholeNullLiteral(value)) return null;
  return value;
}

export function requiredCsvValue(value: string, fieldLabel: string) {
  if (isWholeNullLiteral(value)) {
    throw new Error(`Invalid required field ${fieldLabel}: whole-field null literal is not allowed.`);
  }
  return value;
}

export function requiredNonBlankCsvValue(value: string, fieldLabel: string) {
  const normalized = requiredCsvValue(value, fieldLabel);
  if (normalized.trim() === '') {
    throw new Error(`Invalid required field ${fieldLabel}: blank value is not allowed.`);
  }
  return normalized;
}
