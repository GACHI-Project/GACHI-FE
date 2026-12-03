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

const useScanResultMeasurement = (newsletterId: number | undefined, enabled = true) => {
  const focused = useIsFocused();
  const { authenticated, version } = useSessionScope();
  const visit = useMemo(
    () =>
      focused && authenticated && newsletterId && Number.isInteger(newsletterId) && newsletterId > 0
        ? { version, finish: null as FinishScanMeasurement | null, active: false }
        : null,
    [newsletterId, version, focused, authenticated]
  );

  useLayoutEffect(() => {
    if (!enabled || !visit || !isCurrentSession(visit.version)) return undefined;

    visit.active = true;
    visit.finish ??= startScanMeasurement('result_display');
    return () => {
      visit.active = false;
      // A replay of the layout effect should reuse the original measurement.
      void Promise.resolve().then(() => {
        if (!visit.active) visit.finish?.('cancelled');
      });
    };
  }, [enabled, visit]);

  return {
    onContentLayout: useCallback(() => {
      if (visit?.active) visit.finish?.('success');
    }, [visit]),
    onContentError: useCallback(
      (cause: unknown) => {
        if (!visit?.active || axios.isCancel(cause)) return;
        if (visit.finish?.('failed')) reportScanError('result_display', cause);
      },
      [visit]
    ),
  };
};

export default useScanResultMeasurement;
