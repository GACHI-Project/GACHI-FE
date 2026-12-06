import { fetchSchoolSchedules } from '../api/calendar';
import { fetchChildren, type ChildItem } from '../api/child';
import { fetchSchoolMeals, fetchSchoolTimetables } from '../api/meal';
import { fetchMyInfo } from '../api/user';
import { getUnreadTotal } from '../utils/unreadCount';
import { useServerQuery } from './hooks';

export const useChildrenQuery = () =>
  useServerQuery('children', [], (signal) => fetchChildren(signal));
export const useProfileQuery = () => useServerQuery('profile', [], (signal) => fetchMyInfo(signal));
export const useUnreadQuery = () =>
  useServerQuery('unread', [], (signal) => getUnreadTotal(signal), { staleTime: 0 });
type DateRange = readonly [from: string, to: string];

export const useSchoolMealTimetableQueries = (
  children: readonly ChildItem[],
  [mealFrom, mealTo]: DateRange,
  [timetableFrom, timetableTo]: DateRange
) => {
  // The server derives school groups from the account's children, even for the same dates.
  const childScope = [...children]
    .sort((a, b) => a.id - b.id)
    .map(({ id, officeCode, schoolCode, grade, className }) => [
      id,
      officeCode,
      schoolCode,
      grade,
      className,
    ]);
  const options = { enabled: children.length > 0, staleTime: 5 * 60_000 };
  const mealQuery = useServerQuery(
    'meals',
    [mealFrom, mealTo, childScope],
    (signal) => fetchSchoolMeals(mealFrom, mealTo, signal),
    options
  );
  const timetableQuery = useServerQuery(
    'timetables',
    [timetableFrom, timetableTo, childScope],
    (signal) => fetchSchoolTimetables(timetableFrom, timetableTo, signal),
    options
  );
  return { mealQuery, timetableQuery };
};
export const useSchoolSchedulesQuery = (from: string, to: string) =>
  useServerQuery('schoolSchedules', [from, to], (signal) => fetchSchoolSchedules(from, to, signal));
