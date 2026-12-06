import { useMemo } from 'react';
import type { ChildItem } from '../../api/child';
import type { MealMenu, TimetablePeriod } from '../../api/meal';
import { getMealsForChild, getPeriodsForChild } from '../../api/meal';
import { useSchoolMealTimetableQueries } from '../../query/resources';
import { fmt, getDisplayWeekDays, getNextWeekdays } from '../../utils/date';
import useCurrentDate from '../useCurrentDate';

export type TimetableDay = { date: Date; periods: TimetablePeriod[] };
export type MealDay = { date: Date; menus: MealMenu[] };

const useMealTimetable = (childItems: ChildItem[], selectedChild: ChildItem | undefined) => {
  const today = useCurrentDate();
  const weekDays = useMemo(() => getDisplayWeekDays(new Date(`${today}T12:00:00`)), [today]);
  const mealDays = useMemo(() => getNextWeekdays(5, new Date(`${today}T12:00:00`)), [today]);
  const { mealQuery, timetableQuery } = useSchoolMealTimetableQueries(
    childItems,
    [fmt(mealDays[0]), fmt(mealDays[mealDays.length - 1])],
    [fmt(weekDays[0]), fmt(weekDays[weekDays.length - 1])]
  );
  const schoolTimetables = timetableQuery.data;
  const schoolMeals = mealQuery.data;

  const timetableByDay = useMemo((): TimetableDay[] => {
    if (!selectedChild || !schoolTimetables) return [];
    return weekDays.map((d) => ({
      date: d,
      periods: getPeriodsForChild(schoolTimetables, selectedChild, fmt(d)),
    }));
  }, [schoolTimetables, selectedChild, weekDays]);

  const mealsByDay = useMemo((): MealDay[] => {
    if (!selectedChild || !schoolMeals) return [];
    return mealDays.map((d) => ({
      date: d,
      menus: getMealsForChild(schoolMeals, selectedChild, fmt(d)),
    }));
  }, [schoolMeals, selectedChild, mealDays]);

  const periodCount = useMemo(() => {
    const allPeriods = timetableByDay.flatMap((d) => d.periods.map((p) => p.period));
    return Math.max(6, ...allPeriods);
  }, [timetableByDay]);

  return {
    timetableByDay,
    mealsByDay,
    periodCount,
    timetableQuery,
    mealQuery,
  };
};

export default useMealTimetable;
