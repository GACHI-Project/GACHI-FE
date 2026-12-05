import type { UseQueryResult } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { useTranslation } from 'react-i18next';
import { hasBlockingQueryError } from '../../query/state';
import QueryNotice from '../common/QueryNotice';

export type MealTimetableQueryStatus = Pick<
  UseQueryResult,
  'data' | 'error' | 'isLoading' | 'isFetching' | 'isPaused' | 'refetch'
>;

interface Props extends PropsWithChildren {
  query: MealTimetableQueryStatus;
}

const MealTimetableQueryContent = ({ query, children }: Props) => {
  const { t } = useTranslation();
  const blockingError = hasBlockingQueryError(query);

  if (query.isPaused && query.data === undefined) {
    return <QueryNotice loading message={t('common.waitingConnection')} />;
  }
  if (query.isLoading) return <QueryNotice loading />;

  return (
    <>
      {query.error && (
        <QueryNotice
          message={blockingError ? undefined : t('common.refreshFailed')}
          onRetry={() => {
            void query.refetch({ cancelRefetch: false });
          }}
          retrying={query.isFetching || query.isPaused}
        />
      )}
      {!blockingError && children}
    </>
  );
};

export default MealTimetableQueryContent;
