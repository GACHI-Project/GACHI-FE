import type { ChildItem } from './child';
import { ApiError, toApiError } from './errors';
import { apiClient } from './client';
import { getAuthRequestConfig } from '../auth/session';

export class MealApiError extends ApiError {}

const wrapError = (error: unknown) => toApiError(error, MealApiError);

const getAuthConfig = (version?: number) =>
  getAuthRequestConfig(() => new MealApiError('UNAUTHORIZED', '로그인이 필요합니다.'), version);

export interface MealMenu {
  name: string;
  allergyNums: number[];
}

export interface SchoolMealChild {
  childId: number;
  childName: string;
  grade: number;
  colorCode: string;
}

export interface SchoolMealEntry {
  date: string;
  mealCode: string;
  mealName: string;
  mealPeopleCount: number;
  dishName: string;
  originInfo: string;
  calorieInfo: string;
  nutritionInfo: string;
}

export interface SchoolMealGroup {
  schoolGroupKey: string;
  officeCode: string;
  schoolCode: string;
  schoolName: string;
  childIds: number[];
  children: SchoolMealChild[];
  meals: SchoolMealEntry[];
}

type SchoolChild = Pick<ChildItem, 'id' | 'officeCode' | 'schoolCode'>;

const findSchoolGroupForChild = <
  T extends Pick<SchoolMealGroup, 'officeCode' | 'schoolCode' | 'childIds'>,
>(
  groups: readonly T[],
  child: SchoolChild
) =>
  groups.find(
    (group) =>
      group.childIds.includes(child.id) &&
      group.officeCode === child.officeCode &&
      group.schoolCode === child.schoolCode
  );

const parseDishLine = (dish: string): MealMenu => {
  const cleaned = dish
    .replace(/\*/g, '')
    .replace(/\(현\)/g, '')
    .trim();
  const match = cleaned.match(/^(.*)\s*\(([\d.]+)\)\s*$/);
  if (match) {
    return {
      name: match[1].trim(),
      allergyNums: match[2]
        .split('.')
        .map(Number)
        .filter((n) => !Number.isNaN(n) && n > 0),
    };
  }
  return { name: cleaned, allergyNums: [] };
};

export const parseDishName = (dishName: string): MealMenu[] =>
  dishName
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .map(parseDishLine);

export const fetchSchoolMeals = async (
  fromDate: string,
  toDate: string,
  signal?: AbortSignal
): Promise<SchoolMealGroup[]> => {
  try {
    const config = await getAuthConfig();
    const response = await apiClient.get('/api/v1/calendars/school-meals', {
      ...config,
      params: { fromDate, toDate },
      signal,
    });
    return response.data.result.schoolMeals ?? [];
  } catch (error) {
    throw wrapError(error);
  }
};

export const getMealsForChild = (
  schoolMeals: readonly SchoolMealGroup[],
  child: SchoolChild,
  date: string
): MealMenu[] => {
  const group = findSchoolGroupForChild(schoolMeals, child);
  if (!group) return [];
  const entry =
    group.meals.find(
      (m) => m.date === date && (m.mealCode === '2' || m.mealName.includes('중식'))
    ) ?? group.meals.find((m) => m.date === date);
  if (!entry?.dishName) return [];
  return parseDishName(entry.dishName);
};

export interface TimetablePeriod {
  period: number;
  subject: string;
}

export interface SchoolTimetableEntry {
  date: string;
  academicYear: string;
  semester: string;
  grade: number;
  className: string | null;
  period: number;
  content: string;
}

export interface SchoolTimetableGroup {
  schoolGroupKey: string;
  officeCode: string;
  schoolCode: string;
  schoolName: string;
  childIds: number[];
  children: (SchoolMealChild & { className: string | null })[];
  timetables: SchoolTimetableEntry[];
}

export const fetchSchoolTimetables = async (
  fromDate: string,
  toDate: string,
  signal?: AbortSignal
): Promise<SchoolTimetableGroup[]> => {
  try {
    const config = await getAuthConfig();
    const response = await apiClient.get('/api/v1/calendars/elementary-timetables', {
      ...config,
      params: { fromDate, toDate },
      signal,
    });
    return response.data.result.schoolTimetables ?? [];
  } catch (error) {
    throw wrapError(error);
  }
};

export const getPeriodsForChild = (
  schoolTimetables: readonly SchoolTimetableGroup[],
  child: SchoolChild & Pick<ChildItem, 'grade' | 'className'>,
  date: string
): TimetablePeriod[] => {
  const className = child.className?.trim();
  if (!className) return [];
  const group = findSchoolGroupForChild(schoolTimetables, child);
  if (!group) return [];
  const hasMatchingClass = group.children.some(
    (member) =>
      member.childId === child.id &&
      member.grade === child.grade &&
      member.className?.trim() === className
  );
  if (!hasMatchingClass) return [];

  return group.timetables
    .filter((t) => t.date === date && t.grade === child.grade && t.className?.trim() === className)
    .sort((a, b) => a.period - b.period)
    .map((t) => ({ period: t.period, subject: t.content }));
};
