/**
 * Matches a Holiday's hallScope ('ALL', 'Seminar Hall', 'AV Hall', or full hall display names)
 * consistently across both calendar availability views and booking conflict validation.
 */
export function doesHolidayApplyToHall(
  hallScope: string | null | undefined,
  hallName: string | null | undefined
): boolean {
  const cleanScope = (hallScope || '').trim().toLowerCase();
  if (!cleanScope || cleanScope === 'all') return true;

  const cleanHall = (hallName || '').trim().toLowerCase();
  if (!cleanHall) return false;
  if (cleanScope === cleanHall || cleanHall.includes(cleanScope)) return true;

  if (cleanHall.includes('seminar') && cleanScope.includes('seminar')) {
    return true;
  }

  const isHallAv =
    cleanHall.includes('av') || cleanHall.includes('visvesvaraya') || cleanHall.includes('mv');
  const isScopeAv =
    cleanScope.includes('av') || cleanScope.includes('visvesvaraya') || cleanScope.includes('mv');

  return isHallAv && isScopeAv;
}
