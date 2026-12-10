import type { UseQueryResult } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Text, type StyleProp, type TextStyle } from 'react-native';
import type { SchoolGuideFaqDetail } from '../../api/schoolGuide';
import { hasBlockingQueryError } from '../../query/state';
import QueryNotice from '../common/QueryNotice';

interface Props {
  query: UseQueryResult<SchoolGuideFaqDetail | null>;
  textStyle: StyleProp<TextStyle>;
}

const GuideFaqAnswer = ({ query, textStyle }: Props) => {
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
          message={t(blockingError ? 'guide.answerFailed' : 'common.refreshFailed')}
          onRetry={() => {
            void query.refetch({ cancelRefetch: false });
          }}
          retrying={query.isFetching || query.isPaused}
        />
      )}
      {!blockingError && query.data && <Text style={textStyle}>{query.data.answer}</Text>}
    </>
  );
};

export default GuideFaqAnswer;
