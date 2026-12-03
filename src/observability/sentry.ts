import * as Sentry from '@sentry/react-native';
import { applicationId, nativeApplicationVersion, nativeBuildVersion } from 'expo-application';
import { scanErrorStages, scanOperations, scanOutcomes, scanReasons, scanTriggers } from './scan';

const eventMetadata = (event: Sentry.Event) => ({
  event_id: event.event_id,
  timestamp: event.timestamp,
  platform: event.platform,
  release: event.release,
  dist: event.dist,
  environment: event.environment,
});

export const filterScanError = (event: Sentry.ErrorEvent): Sentry.ErrorEvent | null => {
  const stage = event.tags?.scan_stage;
  const reason = event.tags?.scan_reason;
  if (
    typeof stage !== 'string' ||
    !scanErrorStages.some((value) => value === stage) ||
    typeof reason !== 'string' ||
    !scanReasons.some((value) => value === reason)
  )
    return null;

  const frames = event.exception?.values?.[0]?.stacktrace?.frames?.map((frame) => ({
    filename: frame.filename?.split(/[?#]/)[0],
    abs_path: frame.abs_path?.split(/[?#]/)[0],
    function: frame.function,
    lineno: frame.lineno,
    colno: frame.colno,
    in_app: frame.in_app,
  }));
  const images = event.debug_meta?.images?.flatMap((image) =>
    image.type === 'sourcemap'
      ? [
          {
            type: image.type,
            debug_id: image.debug_id,
            code_file: image.code_file.split(/[?#]/)[0],
          },
        ]
      : []
  );

  return {
    ...eventMetadata(event),
    type: undefined,
    // The scan-only integration list omits SdkInfo, which normally sets this for symbolication.
    platform: 'javascript',
    level: 'error',
    tags: { scan_stage: stage, scan_reason: reason },
    fingerprint: ['scan', stage, reason],
    exception: { values: [{ type: 'Error', value: 'Scan stage failed', stacktrace: { frames } }] },
    debug_meta: { images },
  };
};

const safeSize = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;

export const filterScanTransaction = (
  event: Sentry.TransactionEvent
): Sentry.TransactionEvent | null => {
  const trace = event.contexts?.trace;
  const operation = trace?.op;
  const data = trace?.data;
  const outcome = data?.outcome;
  const trigger = data?.trigger;
  if (
    !trace ||
    typeof operation !== 'string' ||
    !scanOperations.some((stage) => operation === `scan.${stage}`) ||
    typeof outcome !== 'string' ||
    !scanOutcomes.some((value) => value === outcome)
  )
    return null;

  return {
    ...eventMetadata(event),
    type: 'transaction',
    transaction: operation,
    transaction_info: { source: 'custom' },
    start_timestamp: event.start_timestamp,
    spans: [],
    tags: { scan_outcome: outcome },
    contexts: {
      trace: {
        trace_id: trace.trace_id,
        span_id: trace.span_id,
        op: operation,
        data: {
          outcome,
          source: data?.source === 'camera' || data?.source === 'gallery' ? data.source : undefined,
          trigger:
            typeof trigger === 'string' && scanTriggers.some((value) => value === trigger)
              ? trigger
              : undefined,
          pageCount: safeSize(data?.pageCount),
          inputBytes: safeSize(data?.inputBytes),
          outputBytes: safeSize(data?.outputBytes),
        },
      },
    },
  };
};

export const initScanSentry = () => {
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
  if (!dsn) return;
  const configuredEnvironment = process.env.EXPO_PUBLIC_SENTRY_ENVIRONMENT;
  const environment =
    configuredEnvironment === 'preview' || configuredEnvironment === 'production'
      ? configuredEnvironment
      : 'development';
  Sentry.init({
    dsn,
    environment,
    release:
      applicationId && nativeApplicationVersion && nativeBuildVersion
        ? `${applicationId}@${nativeApplicationVersion}+${nativeBuildVersion}`
        : undefined,
    dist: nativeBuildVersion ?? undefined,
    sampleRate: 1,
    tracesSampleRate: environment === 'production' ? 0.1 : 1,
    // Keep the SDK's Expo/Hermes stack frame normalization for uploaded source maps.
    integrations: (defaults) => defaults.filter(({ name }) => name === 'RewriteFrames'),
    enableNative: false,
    sendDefaultPii: false,
    sendClientReports: false,
    tracePropagationTargets: [],
    beforeSend: filterScanError,
    beforeSendTransaction: filterScanTransaction,
  });
};
