export function ordinal(position: number): string {
  const tens = position % 100;
  const units = position % 10;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : units === 1 ? 'st' : units === 2 ? 'nd' : units === 3 ? 'rd' : 'th';
  return `${position}${suffix}`;
}
