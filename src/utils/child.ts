import type { ChildItem, ChildPayload } from '../api/child';
import { CALENDAR_COLORS } from '../constants/child';
import type { ChildInfo } from '../types/child';

export const toChildInfo = (child: ChildItem): ChildInfo => ({
  id: String(child.id),
  name: child.name,
  selectedSchool: {
    schoolCode: child.schoolCode,
    schoolName: child.schoolName,
    englishSchoolName: '',
    schoolKind: '',
    officeCode: child.officeCode,
    officeName: '',
    locationName: child.locationName ?? '',
    roadAddress: child.roadAddress ?? '',
  },
  schoolQuery: child.schoolName,
  grade: child.grade,
  calendarColor: child.colorCode,
  className: child.className ?? '',
});

export const createChild = (id: string): ChildInfo => ({
  id,
  name: '',
  selectedSchool: null,
  schoolQuery: '',
  grade: null,
  calendarColor: CALENDAR_COLORS[0],
  className: null,
});

export const toChildPayload = (child: ChildInfo): ChildPayload => ({
  name: child.name,
  schoolName: child.selectedSchool?.schoolName ?? child.schoolQuery,
  schoolCode: child.selectedSchool?.schoolCode ?? '',
  officeCode: child.selectedSchool?.officeCode ?? '',
  grade: child.grade ?? 1,
  colorCode: child.calendarColor ?? '#2BAEE0',
  className: child.className ?? '',
});
