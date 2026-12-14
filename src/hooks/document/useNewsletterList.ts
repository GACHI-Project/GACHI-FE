import { useIsFocused } from '@react-navigation/native';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { queryClient } from '../../query/client';
import { useDebouncedValue, useSessionScope } from '../../query/hooks';
import { newsletterListOptions } from '../../query/options';
import { hasBlockingQueryError } from '../../query/state';

const useNewsletterList = (selectedChildName: string | undefined, searchQuery: string) => {
  const scope = useSessionScope();
  const focused = useIsFocused();
  const search = searchQuery.trim() || undefined;
  const debounced = useDebouncedValue(search, 500);
  const options = newsletterListOptions(scope, selectedChildName, search);
  const keyHash = JSON.stringify(options.queryKey);
  const enabled = scope.authenticated && search === debounced;
  const query = useInfiniteQuery(
    {
      ...options,
      enabled,
      subscribed: focused,
    },
    queryClient
  );
  const firstFocus = useRef(true);
  const previousKey = useRef(keyHash);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current || previousKey.current !== keyHash) {
        firstFocus.current = false;
        previousKey.current = keyHash;
        return;
      }
      void queryClient.invalidateQueries(
        { queryKey: JSON.parse(keyHash), exact: true },
        { cancelRefetch: false }
      );
    }, [keyHash])
  );
  const { data, error, fetchNextPage, fetchStatus, hasNextPage, isFetchNextPageError } = query;
  const visibleNewsletters =
    data?.pages.flatMap((page) =>
      page.newsletters.filter((doc) => doc.title != null || doc.status === 'PAUSED')
    ) ?? [];
  const hasVisibleNewsletters = visibleNewsletters.length > 0;
  const loadError = hasBlockingQueryError(query) || (!!error && !hasVisibleNewsletters);
  const canLoadMore =
    focused &&
    enabled &&
    fetchStatus === 'idle' &&
    hasNextPage &&
    !loadError &&
    !isFetchNextPageError;
  const loadMore = useCallback(async () => {
    if (canLoadMore) await fetchNextPage({ cancelRefetch: false });
  }, [canLoadMore, fetchNextPage]);

  useEffect(() => {
    if (data && !hasVisibleNewsletters) void loadMore();
  }, [data, hasVisibleNewsletters, loadMore]);

  return {
    visibleNewsletters,
    isEmpty: query.isSuccess && !hasVisibleNewsletters && !hasNextPage,
    isLoading:
      search !== debounced ||
      (!hasVisibleNewsletters && (fetchStatus === 'fetching' || (hasNextPage && !error))),
    isLoadingMore: hasVisibleNewsletters && query.isFetchingNextPage,
    loadError,
    refreshError: !!error && !loadError,
    isWaiting: !hasVisibleNewsletters && fetchStatus === 'paused',
    retry: async () => {
      if (!focused || !enabled || fetchStatus !== 'idle') return;
      if (isFetchNextPageError) await fetchNextPage({ cancelRefetch: false });
      else await query.refetch({ cancelRefetch: false });
    },
    loadMore,
  };
};
export default useNewsletterList;
