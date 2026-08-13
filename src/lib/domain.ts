/** Domain verified flag from API (number or boolean). */
export function isDomainVerified(value: number | boolean | undefined | null): boolean {
  return value === 1 || value === true;
}
