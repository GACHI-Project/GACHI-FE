import type { ChildInfo } from '../types/child';

export const isChildComplete = (child: ChildInfo): boolean =>
  child.name.trim().length > 0 &&
  (child.selectedSchool !== null || child.schoolQuery.trim().length > 0) &&
  child.grade !== null &&
  child.calendarColor !== null &&
  (child.className?.trim().length ?? 0) > 0;
