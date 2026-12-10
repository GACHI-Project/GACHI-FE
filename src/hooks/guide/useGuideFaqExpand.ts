import { useState } from 'react';
import { getSchoolGuideFaqDetail } from '../../api/schoolGuide';
import { useServerQuery } from '../../query/hooks';

const useGuideFaqExpand = () => {
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const detailQuery = useServerQuery(
    'guide',
    ['detail', expandedId],
    (signal) =>
      expandedId === null ? Promise.resolve(null) : getSchoolGuideFaqDetail(expandedId, signal),
    { enabled: expandedId !== null }
  );
  return {
    expandedId,
    detailQuery,
    handleExpand: (id: number) => setExpandedId((current) => (current === id ? null : id)),
    clearExpand: () => setExpandedId(null),
  };
};
export default useGuideFaqExpand;
