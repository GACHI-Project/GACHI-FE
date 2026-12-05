import { useLayoutEffect, useState } from 'react';
import type { ChildItem } from '../../api/child';

const useSelectedChild = (children: readonly Pick<ChildItem, 'id'>[]) => {
  const [selectedId, selectChild] = useState<number | null>(() => children[0]?.id ?? null);
  const activeIdx = Math.max(
    0,
    children.findIndex((child) => child.id === selectedId)
  );
  const activeId = children[activeIdx]?.id ?? null;

  useLayoutEffect(() => {
    if (activeId !== selectedId) selectChild(activeId);
  }, [activeId, selectedId]);

  return { activeIdx, selectChild };
};

export default useSelectedChild;
