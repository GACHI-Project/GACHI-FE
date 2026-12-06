import * as Sentry from '@sentry/react-native';
import axios from 'axios';
import { ApiError } from '../api/errors';
import { getSessionVersion, isCurrentSession, subscribeSession } from '../utils/authSession';

interface ScanAttributes {
  pageCount?: number;
  inputBytes?: number;
  source?: 'camera' | 'gallery';
  trigger?: (typeof scanTriggers)[number];
}

export const scanOperations = ['compression', 'upload', 'analysis_wait', 'result_display'] as const;

export const scanErrorStages = [
  ...scanOperations,
  'status',
  'resume',
  'retry-analysis',
  'skip',
] as const;

export const scanReasons = [
  'network',
  'timeout',
  'authentication',
  'server',
  'rejected',
  'unexpected',
  'analysis_failed',
  'ocr_failed',
  'translation_failed',
] as const;

export const scanTriggers = ['refresh', 'resume', 'retry-analysis', 'skip'] as const;

export const scanOutcomes = ['success', 'failed', 'paused', 'cancelled'] as const;

type ScanStage = (typeof scanOperations)[number];
type ScanErrorStage = (typeof scanErrorStages)[number];
type Outcome = (typeof scanOutcomes)[number];
type Reason = (typeof scanReasons)[number];

export const isScanTelemetryEnabled = () => Boolean(Sentry.getClient()?.getDsn());

export const reportScanError = (stage: ScanErrorStage, cause?: unknown, reason?: Reason) => {
  if (!isScanTelemetryEnabled() || axios.isCancel(cause)) return;
  let category = reason ?? 'unexpected';
  if (cause instanceof ApiError) {
    if (cause.code === 'NL4091') return;
    if (cause.status === 401 || cause.status === 403 || cause.code === 'UNAUTHORIZED') {
      category = 'authentication';
    } else if (cause.status && cause.status >= 500) category = 'server';
    else category = 'rejected';
  } else if (axios.isAxiosError(cause)) {
    if (cause.code === 'ECONNABORTED' || cause.code === 'ETIMEDOUT') category = 'timeout';
    else if (!cause.response) category = 'network';
  }

  // Keep the current call site for symbolication without retaining the original error.
  try {
    Sentry.captureException(new Error('Scan stage failed'), {
      tags: { scan_stage: stage, scan_reason: category },
    });
  } catch {
    // Error reporting must preserve the original scan failure.
  }
};

export const startScanMeasurement = (
  stage: ScanStage,
  attributes: ScanAttributes = {},
  started = performance.now()
) => {
  if (!isScanTelemetryEnabled()) return () => false;

  const session = getSessionVersion();
  const startedAt = (Date.now() - (performance.now() - started)) / 1000;
  let finished = false;

  const finish = (outcome: Outcome, getOutputBytes?: () => number | undefined) => {
    if (finished) return false;
    finished = true;
    unsubscribe();
    const currentSession = isCurrentSession(session);
    const endedAt = startedAt + (performance.now() - started) / 1000;
    // Create the span with both timestamps at once so leaving the screen cannot
    // leave an active SDK span or propagate a trace header to the API.
    try {
      Sentry.startInactiveSpan({
        name: `scan.${stage}`,
        op: `scan.${stage}`,
        startTime: startedAt,
        forceTransaction: true,
        parentSpan: null,
        attributes: {
          ...attributes,
          outputBytes: currentSession ? getOutputBytes?.() : undefined,
          outcome: currentSession ? outcome : 'cancelled',
        },
      }).end(endedAt);
    } catch {
      // A telemetry failure must not interrupt a scan or session invalidation.
    }
    return currentSession;
  };
  const unsubscribe = subscribeSession(() => {
    if (!isCurrentSession(session)) finish('cancelled');
  });
  return finish;
};

export type FinishScanMeasurement = ReturnType<typeof startScanMeasurement>;
