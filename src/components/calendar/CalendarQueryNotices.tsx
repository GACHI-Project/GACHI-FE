import type { UseQueryResult } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { isTransientQueryError } from '../../query/state';
import QueryNotice from '../common/QueryNotice';

export type CalendarQueryState = Pick<
  UseQueryResult,
  'data' | 'error' | 'isLoading' | 'isFetching' | 'isPaused' | 'isSuccess' | 'refetch'
>;

interface Props {
  entries: { query: CalendarQueryState; messageKey: string }[];
}

const CalendarQueryNotices = ({ entries }: Props) => {
  const { t } = useTranslation();
  const waiting = entries.some(({ query }) => query.isPaused && query.data === undefined);
  const loading = entries.some(({ query }) => query.isLoading);

  return (
    <>
      {(waiting || loading) && (
        <QueryNotice loading message={waiting ? t('common.waitingConnection') : undefined} />
      )}
      {entries.map(({ query, messageKey }) => {
        if (!query.error) return null;
        const message = t(messageKey);
        const retry = () => {
          void query.refetch({ cancelRefetch: false });
        };
        return (
          <QueryNotice
            key={messageKey}
            message={message}
            retrying={query.isFetching || query.isPaused}
            onRetry={isTransientQueryError(query.error) ? retry : undefined}
            retryAccessibilityLabel={`${message} ${t('common.retry')}`}
          />
        );
      })}
    </>
  );
};

export default CalendarQueryNotices;
