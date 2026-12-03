import { useIsFocused } from '@react-navigation/native';
import { useCallback, useLayoutEffect, useMemo } from 'react';
import axios from 'axios';
import {
  reportScanError,
  startScanMeasurement,
  type FinishScanMeasurement,
} from '../../observability/scan';
import { useSessionScope } from '../../query/hooks';
import { isCurrentSession } from '../../utils/authSession';

const useScanResultMeasurement = (newsletterId: number | undefined) => {
  const focused = useIsFocused();
  const { authenticated, version } = useSessionScope();
  const visit = useMemo(
    () => ({ newsletterId, version, finish: null as FinishScanMeasurement | null, focused: false }),
    [newsletterId, version]
  );

  useLayoutEffect(() => {
    if (
      !focused ||
      !authenticated ||
      !visit.newsletterId ||
      !Number.isInteger(visit.newsletterId) ||
      visit.newsletterId <= 0 ||
      !isCurrentSession(visit.version)
    )
      return undefined;

    visit.focused = true;
    visit.finish ??= startScanMeasurement('result_display');
    return () => {
      visit.focused = false;
      // A replay of the layout effect should reuse the original measurement.
      void Promise.resolve().then(() => {
        if (!visit.focused) visit.finish?.('cancelled');
      });
    };
  }, [authenticated, focused, visit]);

  return {
    onContentLayout: useCallback(() => {
      if (visit.focused) visit.finish?.('success');
    }, [visit]),
    onContentError: useCallback(
      (cause: unknown) => {
        if (!visit.focused || axios.isCancel(cause)) return;
        if (visit.finish?.('failed')) reportScanError('result_display', cause);
      },
      [visit]
    ),
    cancel: () => visit.finish?.('cancelled'),
  };
};

export default useScanResultMeasurement;
