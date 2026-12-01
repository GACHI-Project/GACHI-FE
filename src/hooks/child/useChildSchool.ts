import { useEffect } from 'react';
import { searchSchools } from '../../api/school';
import { useDebouncedValue, useServerQuery } from '../../query/hooks';
import { schoolClassesResource } from '../../query/schools';
import type { ChildInfo } from '../../types/child';
import type { SchoolResult } from '../../types/school';

export const useChildSchoolSearch = (schoolQuery: string, selectedSchool: SchoolResult | null) => {
  const keyword = schoolQuery.trim();
  const debounced = useDebouncedValue(keyword, 500);
  const query = useServerQuery(
    'schools',
    ['search', keyword],
    (signal) => searchSchools(keyword, 10, signal),
    {
      public: true,
      enabled: !!keyword && keyword === debounced && !selectedSchool,
      staleTime: 300000,
    }
  );
  const results = query.data ?? [];
  const isSearching = !!keyword && !selectedSchool && (keyword !== debounced || query.isLoading);
  return { results, isSearching };
};

export const useChildSchoolClasses = (
  selectedSchool: SchoolResult | null,
  grade: number | null,
  className: string | null,
  onUpdate: (updates: Partial<ChildInfo>) => void
) => {
  const { params, fetch, options } = schoolClassesResource(selectedSchool, grade);
  const classQuery = useServerQuery('schools', params, fetch, options);
  const classes = classQuery.data ?? [];
  const { isError, isSuccess, fetchStatus } = classQuery;
  const hasClasses = classes.length > 0;
  const missingClassName =
    className && hasClasses && !classes.some((item) => item.className === className)
      ? className
      : null;
  const isWaitingForConnection = fetchStatus === 'paused';
  const isRefreshingSelection = !!missingClassName && fetchStatus === 'fetching' && !isError;
  const isLoading = classQuery.isLoading || isRefreshingSelection;
  useEffect(() => {
    if (isSuccess && fetchStatus === 'idle' && missingClassName) {
      onUpdate({ className: null });
    }
  }, [isSuccess, fetchStatus, missingClassName, onUpdate]);

  const showButtons = !isLoading && hasClasses && (!isError || isWaitingForConnection);
  const showInput = !isLoading && !showButtons && !!selectedSchool && grade !== null;

  return {
    classes,
    isLoading,
    isWaitingForConnection,
    showButtons,
    showInput,
    showCurrentClass: isLoading || (isWaitingForConnection && !!missingClassName),
  };
};
