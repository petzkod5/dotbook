/** A marker or page number as printed: its position from 1, at least two digits. */
export const number = (i: number): string => String(i + 1).padStart(2, "0");
