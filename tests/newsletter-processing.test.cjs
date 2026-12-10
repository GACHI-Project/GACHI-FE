/* eslint-env node */
const assert = require('node:assert/strict');
const { test, afterEach } = require('node:test');
const { QueryObserver, MutationObserver } = require('@tanstack/react-query');
const axios = require('axios');
const { hookHarness, queuedApi } = require('./helpers/hookHarness.cjs');
const { queryRuntime } = require('./helpers/queryRuntime.cjs');

const cleanups = [];
afterEach(() => {
  cleanups
    .splice(0)
    .reverse()
    .forEach((cleanup) => cleanup());
});

const snapshot = (status, extra = {}) => ({
  status,
  progressPercent: status === 'COMPLETED' ? 100 : 30,
  progressMessage: '',
  ...extra,
});
const paused = () => snapshot('PAUSED', { pausedPageNo: 2, retryable: true, skippable: true });

const setup = (
  input = { photoUris: ['first.jpg'], childId: 1 },
  { automaticRetry = false, realHooks = false } = {}
) => {
  const api = Object.fromEntries(
    ['upload', 'resume', 'retry', 'skip', 'status'].map((name) => [name, queuedApi()])
  );
  const runtime = queryRuntime();
  cleanups.push(runtime.dispose);
  if (automaticRetry) {
    runtime.client.setDefaultOptions({
      queries: {
        ...runtime.client.getDefaultOptions().queries,
        retry: runtime.defaults.queries.retry,
        retryDelay: 0,
      },
    });
  }
  const telemetry = [];
  const sentry = {
    getClient: () => ({ getDsn: () => 'test-dsn' }),
    startInactiveSpan: ({ name, attributes }) => ({
      end: () => telemetry.push({ name, ...attributes }),
    }),
    captureException: (error, { tags }) => telemetry.push({ message: error.message, ...tags }),
  };
  let options;
  let observer;
  const runner = hookHarness(
    'src/hooks/scan/useNewsletterProcessing.ts',
    (react, focused) => {
      const useQuery = (inputOptions) => {
        options = { ...inputOptions, gcTime: Infinity, _optimisticResults: 'optimistic' };
        const [view] = react.useState(() => new QueryObserver(runtime.client, options));
        observer = view;
        const result = view.getOptimisticResult(options);
        react.useEffect(() => view.setOptions(options), [view, options]);
        const active = focused() && options.subscribed !== false;
        react.useSyncExternalStore(
          react.useCallback(
            (notify) => {
              if (!active) return () => {};
              const unsubscribe = view.subscribe(notify);
              view.updateResult();
              return unsubscribe;
            },
            [view, active]
          ),
          () => view.getCurrentResult()
        );
        return result;
      };
      return {
        axios,
        '@sentry/react-native': sentry,
        '../api/errors': { ApiError: Error },
        '@react-navigation/native': { useIsFocused: focused },
        'react-i18next': { useTranslation: () => ({ i18n: { language: 'ko' } }) },
        '@tanstack/react-query': {
          useQuery,
          useMutation: (mutationOptions) => {
            const [mutation] = react.useState(
              () => new MutationObserver(runtime.client, mutationOptions)
            );
            react.useEffect(
              () => mutation.setOptions(mutationOptions),
              [mutation, mutationOptions]
            );
            return { mutateAsync: mutation.mutate };
          },
        },
        '../../api/newsletter': {
          uploadNewsletter: api.upload.request,
          resumeNewsletter: api.resume.request,
          retryAnalysis: api.retry.request,
          skipNewsletterPage: api.skip.request,
          getNewsletterStatus: api.status.request,
        },
        '../../query/client': runtime.load('src/query/client.ts'),
        '../../query/state': runtime.load('src/query/state.ts'),
        '../../utils/authSession': runtime.session,
        '../utils/authSession': runtime.session,
        './client': runtime.load('src/query/client.ts'),
        './options': runtime.load('src/query/options.ts'),
        '../../query/hooks': {
          useApiMutation: (fn) => fn,
          useSessionScope: () => ({
            ...react.useSyncExternalStore(
              runtime.session.subscribeSession,
              runtime.session.getSessionSnapshot
            ),
            language: 'ko',
          }),
          useServerQuery: (domain, params, fetch, queryOptions) =>
            useQuery({
              ...runtime
                .load('src/query/options.ts')
                .serverOptions(runtime.scope(), domain, params, fetch),
              ...queryOptions,
            }),
        },
      };
    },
    { performance },
    'default',
    ['src/observability/scan.ts', ...(realHooks ? ['src/query/hooks.ts'] : [])]
  );
  cleanups.push(runner.unmount);
  runner.render(input);
  return {
    api,
    runtime,
    telemetry,
    runner,
    get result() {
      return runner.result;
    },
    open: (next, beforeEffects = false) =>
      beforeEffects ? runner.renderBeforeEffects(next) : runner.render(next),
    poll: () => observer.refetch({ throwOnError: true }),
    interval: () => options.refetchInterval({ state: observer.getCurrentQuery().state }),
  };
};

const waitFor = async (
  screen,
  predicate,
  message = 'Expected processing state was not reached'
) => {
  const deadline = Date.now() + 5000;
  const check = async () => {
    await screen.runner.flush();
    if (predicate()) return;
    assert.ok(Date.now() < deadline, message);
    await check();
  };
  await check();
};

const start = async (screen, status = paused()) => {
  await waitFor(screen, () => screen.api.upload.calls.length === 1);
  screen.api.upload.calls[0].resolve({ newsletterId: 1, status: 'PENDING' });
  await waitFor(screen, () => screen.api.status.calls.length === 1);
  screen.api.status.calls[0].resolve(status);
  await waitFor(screen, () => screen.result.status?.status === status.status);
};

[
  ['skipPage', 'skip', paused()],
  ['skipPage', 'skip', { ...paused(), retryable: false }],
  ['retry', 'resume', paused()],
  ['retry', 'retry', snapshot('FAILED', { canRetry: true })],
].forEach(([action, endpoint, status]) => {
  test(`error retry repeats the failed ${endpoint} command (resume allowed: ${status.retryable})`, async () => {
    const screen = setup();
    await start(screen, status);
    const failed = screen.result[action]();
    screen.api[endpoint].calls[0].reject(Object.assign(new Error('Unavailable'), { status: 503 }));
    await failed;
    await screen.runner.flush();
    assert.equal(screen.result.error.kind, 'action');
    assert.equal(screen.result.error.retryable, true);
    const retry = screen.result.retryError();
    await screen.result.retryError();
    assert.equal(screen.api[endpoint].calls.length, 2);
    assert.deepEqual(screen.api[endpoint].calls[1].args, screen.api[endpoint].calls[0].args);
    assert.equal(
      screen.api.skip.calls.length + screen.api.resume.calls.length + screen.api.retry.calls.length,
      2
    );
    screen.api[endpoint].calls[1].resolve({ newsletterId: 1, status: 'PROCESSING' });
    await waitFor(screen, () => screen.api.status.calls.length === 2);
    screen.api.status.calls[1].resolve(snapshot('COMPLETED'));
    await retry;
    await screen.runner.flush();
    assert.equal(screen.result.phase, 'completed');
  });
});

test('a newer status failure makes an alert retry GET instead of repeating a failed skip', async () => {
  const screen = setup();
  await start(screen);
  const failed = screen.result.skipPage();
  screen.api.skip.calls[0].reject(Object.assign(new Error('Skip failed'), { status: 503 }));
  await failed;
  await screen.runner.flush();
  const retainedRetry = screen.result.retryError;
  const read = screen.poll().catch(() => {});
  screen.api.status.calls[1].reject(Object.assign(new Error('Read failed'), { status: 503 }));
  await read;
  await screen.runner.flush();
  assert.equal(screen.result.error.kind, 'status');
  const retry = retainedRetry();
  assert.equal(screen.api.status.calls.length, 3);
  assert.equal(screen.api.skip.calls.length, 1);
  assert.equal(screen.api.resume.calls.length, 0);
  screen.api.status.calls[2].resolve(paused());
  await retry;
});

test('an error retry cannot skip a different page after the server advances', async () => {
  const screen = setup();
  await start(screen);
  const failed = screen.result.skipPage();
  screen.api.skip.calls[0].reject(Object.assign(new Error('Skip failed'), { status: 503 }));
  await failed;
  await screen.runner.flush();
  assert.equal(screen.api.skip.calls[0].args[1], 2);
  const retainedRetry = screen.result.retryError;
  const read = screen.poll();
  screen.api.status.calls[1].resolve({ ...paused(), pausedPageNo: 3 });
  await read;
  await screen.runner.flush();
  assert.equal(screen.result.error.retryable, false);
  await retainedRetry();
  assert.equal(screen.api.skip.calls.length, 1);
  assert.equal(screen.api.resume.calls.length, 0);
});

const loadingView = (screen) => {
  const alerts = [];
  const jsx = (type, props) => ({ type, props });
  const view = hookHarness('app/scan/loading.tsx', {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '@expo/vector-icons': {},
    'expo-router': { router: {}, useLocalSearchParams: () => ({ photoUri: 'first.jpg' }) },
    'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
    'react-native': {
      Alert: { alert: (...args) => alerts.push(args) },
      Animated: { View: 'Animated.View' },
    },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
    '../../src/api/newsletter': {},
    '../../src/components/common/Header': {},
    '../../src/components/scan/PdfScanPreview': {},
    '../../src/components/scan/ScanHelpModal': {},
    '../../src/components/scan/ScanStepIndicator': {},
    '../../src/constants/colors': screen.runtime.load('src/constants/colors.ts'),
    '../../src/constants/scan': { SCAN_FRAME_H: 300 },
    '../../src/hooks/useResponsiveLayout': { default: () => ({ height: 800, isCompact: false }) },
    '../../src/hooks/scan/useNewsletterProcessing': { default: () => screen.result },
    '../../src/hooks/scan/useNewsletterProcessingAnimation': { default: () => ({}) },
    '../../src/styles/scan/loading': { default: {} },
    '../../src/utils/newsletterPaused': {
      getPausedTitle: () => '',
      getPausedDescription: () => '',
    },
    '../../src/utils/scanNavigation': {},
  });
  cleanups.push(view.unmount);
  return { view, alerts };
};

test('the loading alert retries a failed skip without sending resume', async () => {
  const screen = setup();
  await start(screen);
  const failed = screen.result.skipPage();
  screen.api.skip.calls[0].reject(Object.assign(new Error('Unavailable'), { status: 503 }));
  await failed;
  await screen.runner.flush();
  const { view, alerts } = loadingView(screen);
  view.render();
  assert.equal(alerts.length, 1);
  const retryButton = alerts[0][2].find(
    (button) => button.text === 'scan.loading.paused.retryButton'
  );
  retryButton.onPress();
  assert.equal(screen.api.skip.calls.length, 2);
  assert.equal(screen.api.skip.calls[1].args[1], 2);
  assert.equal(screen.api.resume.calls.length, 0);
  screen.api.skip.calls[1].resolve({ newsletterId: 1, status: 'PROCESSING' });
  await waitFor(screen, () => screen.api.status.calls.length === 2);
  screen.api.status.calls[1].resolve(snapshot('COMPLETED'));
  await waitFor(screen, () => screen.result.phase === 'completed');
});

test('progress refreshes do not repeat a write alert but new write and read failures do', async () => {
  const screen = setup();
  await start(screen);
  const cause = Object.assign(new Error('Response lost'), { status: 503 });
  const failed = screen.result.retry();
  screen.api.resume.calls[0].reject(cause);
  await failed;
  await screen.runner.flush();
  const { view, alerts } = loadingView(screen);
  view.render();
  assert.equal(alerts.length, 1);
  const firstId = screen.result.error.id;
  const checkProgress = async (progressPercent) => {
    const read = screen.poll();
    screen.api.status.calls.at(-1).resolve(snapshot('PROCESSING', { progressPercent }));
    await read;
    await screen.runner.flush();
    view.render();
    assert.equal(alerts.length, 1);
    assert.equal(screen.result.error.id, firstId);
  };
  await checkProgress(30);
  await checkProgress(40);
  const read = screen.poll();
  screen.api.status.calls.at(-1).resolve(paused());
  await read;
  await screen.runner.flush();
  const failedAgain = screen.result.retry();
  screen.api.resume.calls[1].reject(cause);
  await failedAgain;
  await screen.runner.flush();
  view.render();
  assert.equal(alerts.length, 2);
  assert.notEqual(screen.result.error.id, firstId);
  const checkReadFailure = async (expectedAlerts) => {
    const failedRead = screen.poll().catch(() => {});
    screen.api.status.calls.at(-1).reject(cause);
    await failedRead;
    await screen.runner.flush();
    view.render();
    assert.equal(screen.result.error.kind, 'status');
    assert.equal(alerts.length, expectedAlerts);
    view.render();
    assert.equal(alerts.length, expectedAlerts);
  };
  await checkReadFailure(3);
  await checkReadFailure(4);
  const recovered = screen.poll();
  screen.api.status.calls.at(-1).resolve(snapshot('PROCESSING', { progressPercent: 60 }));
  await recovered;
  await screen.runner.flush();
  view.render();
  assert.equal(screen.result.error.kind, 'action');
  assert.equal(alerts.length, 4);
});

[false, true].forEach((canRetry) => {
  test(`a FAILED start response waits for GET retry permission (${canRetry})`, async () => {
    const screen = setup({ photoUris: [], resumeNewsletterId: 1 });
    screen.api.resume.calls[0].resolve({ newsletterId: 1, status: 'FAILED' });
    await waitFor(screen, () => screen.api.status.calls.length === 1);
    assert.equal(screen.result.status.status, 'FAILED');
    assert.equal(screen.result.canRetry, false);
    assert.equal(screen.result.error.retryable, false);
    void screen.result.retry();
    void screen.result.retryError();
    assert.equal(screen.api.retry.calls.length, 0);
    screen.api.status.calls[0].resolve(snapshot('FAILED', { canRetry }));
    await waitFor(screen, () => screen.result.status.canRetry === canRetry);
    assert.equal(screen.result.canRetry, canRetry);
    const retry = screen.result.retryError();
    assert.equal(screen.api.retry.calls.length, canRetry ? 1 : 0);
    if (canRetry) {
      screen.api.retry.calls[0].resolve({ newsletterId: 1, status: 'PROCESSING' });
      await waitFor(screen, () => screen.api.status.calls.length === 2);
      screen.api.status.calls[1].resolve(snapshot('COMPLETED'));
    }
    await retry;
  });
});

['retry', 'retryError', 'skipPage'].forEach((action) => {
  test(`${action} refuses a command when the shared status advances before the next render`, async () => {
    const screen = setup();
    await start(screen);
    const failed = screen.result.skipPage();
    screen.api.skip.calls[0].reject(Object.assign(new Error('Response lost'), { status: 503 }));
    await failed;
    await screen.runner.flush();
    const retained = screen.result[action];
    const key = screen.runtime.key('newsletterStatus', 1);
    screen.runtime.client.setQueryData(key, { ...paused(), pausedPageNo: 3 });
    assert.equal(screen.result.status.pausedPageNo, 2);
    void retained();
    assert.equal(screen.api.skip.calls.length, 1);
    assert.equal(screen.api.resume.calls.length, 0);
    assert.equal(screen.api.retry.calls.length, 0);
    screen.runner.render();
    assert.equal(screen.result.status.pausedPageNo, 3);
    const skip = screen.result.skipPage();
    assert.equal(screen.api.skip.calls[1].args[1], 3);
    screen.api.skip.calls[1].resolve({ newsletterId: 1, status: 'PROCESSING' });
    await waitFor(screen, () => screen.api.status.calls.length === 2);
    screen.api.status.calls[1].resolve(snapshot('COMPLETED'));
    await skip;
  });
});

test('a read failure before the next render blocks stale writes until its GET retry is committed', async () => {
  const screen = setup();
  await start(screen);
  const retained = screen.result.retry;
  const read = screen.poll().catch(() => {});
  screen.api.status.calls[1].reject(Object.assign(new Error('Read failed'), { status: 503 }));
  await read;
  assert.equal(screen.result.error, null);
  void retained();
  assert.equal(screen.api.resume.calls.length, 0);
  screen.runner.render();
  assert.equal(screen.result.error.kind, 'status');
  const retry = screen.result.retryError();
  assert.equal(screen.api.status.calls.length, 3);
  screen.api.status.calls[2].resolve(snapshot('COMPLETED'));
  await retry;
});

test('start status stays local until a server status read populates the shared cache', async () => {
  const screen = setup();
  screen.api.upload.calls[0].resolve({ newsletterId: 1, status: 'PROCESSING' });
  await waitFor(screen, () => screen.api.status.calls.length === 1);
  assert.equal(screen.result.status.status, 'PROCESSING');
  const key = screen.runtime.key('newsletterStatus', 1);
  assert.equal(screen.runtime.client.getQueryData(key), undefined);
  screen.api.status.calls[0].resolve(paused());
  await waitFor(screen, () => screen.result.phase === 'paused');
  assert.equal(screen.runtime.client.getQueryData(key).status, 'PAUSED');
});

test('upload starts once across rerenders and processing polls until completion invalidates results', async () => {
  const screen = setup();
  screen.runtime.client.setQueryData(screen.runtime.key('summary', 1), { old: true });
  screen.runner.render();
  assert.equal(screen.api.upload.calls.length, 1);
  assert.equal(screen.result.phase, 'starting');
  await start(screen, snapshot('PROCESSING'));
  assert.equal(screen.result.phase, 'processing');
  assert.equal(screen.interval(), 2000);
  const poll = screen.poll();
  screen.api.status.calls[1].resolve(snapshot('COMPLETED'));
  await poll;
  await screen.runner.flush();
  assert.equal(screen.result.phase, 'completed');
  assert.equal(screen.interval(), false);
  assert.equal(
    screen.runtime.client.getQueryState(screen.runtime.key('summary', 1)).isInvalidated,
    true
  );
  assert.equal(screen.api.retry.calls.length, 0);
});

['retry', 'skipPage'].forEach((action) => {
  const apiName = action === 'retry' ? 'resume' : 'skip';
  test(`${action} serializes commands before rerender and refreshes the server after success`, async () => {
    const screen = setup();
    await start(screen);
    assert.equal(screen.result.phase, 'paused');
    assert.equal(screen.interval(), false);
    const pending = screen.result[action]();
    screen.result.retry();
    screen.result.skipPage();
    assert.equal(screen.api[apiName].calls.length, 1);
    assert.equal(screen.api.resume.calls.length + screen.api.skip.calls.length, 1);
    screen.runner.render();
    assert.equal(screen.result.action, action === 'retry' ? 'retry' : 'skip');
    screen.api[apiName].calls[0].resolve({ newsletterId: 1, status: 'PROCESSING' });
    await screen.runner.flush();
    assert.equal(screen.api.status.calls.length, 2);
    screen.api.status.calls[1].resolve(snapshot('PROCESSING'));
    await pending;
    await screen.runner.flush();
    assert.equal(screen.result.action, null);
    assert.equal(screen.result.phase, 'processing');
    assert.equal(screen.interval(), 2000);
  });

  test(`${action} failure retains the paused snapshot and allows another attempt`, async () => {
    const screen = setup();
    await start(screen);
    const pending = screen.result[action]();
    screen.api[apiName].calls[0].reject(new Error('Write failed'));
    await pending;
    await screen.runner.flush();
    assert.equal(screen.result.phase, 'paused');
    assert.equal(screen.result.error.kind, 'action');
    assert.equal(screen.result.status.pausedPageNo, 2);
    assert.equal(screen.result.action, null);
    const retry = screen.result[action]();
    screen.api[apiName].calls[1].resolve({ newsletterId: 1, status: 'PROCESSING' });
    await screen.runner.flush();
    screen.api.status.calls[1].resolve(snapshot('COMPLETED'));
    await retry;
    await screen.runner.flush();
    assert.equal(screen.result.phase, 'completed');
    assert.equal(screen.result.error, null);
  });

  ['success', 'failure'].forEach((outcome) => {
    test(`old ${action} ${outcome} cannot refresh, alert or unlock another document`, async () => {
      const screen = setup();
      await start(screen);
      const oldCallback = screen.result[action];
      const old = oldCallback();
      screen.open({ photoUris: ['second.jpg'], childId: 2 });
      assert.equal(screen.result.newsletterId, null);
      assert.equal(screen.result.status, undefined);
      screen.api.upload.calls[1].resolve({ newsletterId: 2, status: 'PENDING' });
      await screen.runner.flush();
      screen.api.status.calls[1].resolve(paused());
      await screen.runner.flush();
      const current = screen.result[action]();
      await oldCallback();
      assert.equal(screen.api[apiName].calls.length, 2);
      if (outcome === 'success') screen.api[apiName].calls[0].resolve({ status: 'PROCESSING' });
      else screen.api[apiName].calls[0].reject(new Error('Old failure'));
      await old;
      await screen.runner.flush();
      assert.equal(screen.result.newsletterId, 2);
      assert.equal(screen.result.error, null);
      assert.equal(screen.result.action, action === 'retry' ? 'retry' : 'skip');
      assert.equal(screen.api.status.calls.length, 2);
      screen.api[apiName].calls[1].resolve({ status: 'PROCESSING' });
      await screen.runner.flush();
      screen.api.status.calls[2].resolve(snapshot('PROCESSING'));
      await current;
      await screen.runner.flush();
      assert.equal(screen.result.action, null);
    });
  });
});

test('a committed input change invalidates pending commands before passive effects', async () => {
  const screen = setup();
  await start(screen);
  const pending = screen.result.retry();
  screen.open({ photoUris: ['second.jpg'] }, true);
  screen.api.resume.calls[0].reject(new Error('Late failure'));
  await pending;
  assert.equal(screen.result.error, null);
  assert.equal(screen.result.status, undefined);
  screen.runner.render();
  assert.equal(screen.api.upload.calls.length, 2);
});

['blur', 'unmount', 'session'].forEach((exit) => {
  test(`${exit} ignores late write errors and retained callbacks`, async () => {
    const screen = setup();
    await start(screen);
    const { retry } = screen.result;
    const pending = retry();
    if (exit === 'session') screen.runtime.session.invalidateSession();
    else screen.runner[exit]();
    screen.api.resume.calls[0].reject(new Error('Late failure'));
    await pending;
    await retry();
    assert.equal(screen.api.resume.calls.length, 1);
    assert.equal(screen.runner.postUnmountUpdates, 0);
    assert.equal(screen.result.error, null);
    if (exit === 'blur') {
      screen.runner.focus();
      await screen.runner.flush();
      assert.equal(screen.api.upload.calls.length, 1);
    }
  });
});

test('a new input ignores an older upload and starts polling only the new document', async () => {
  const screen = setup();
  screen.open({ photoUris: ['second.jpg'] });
  screen.api.upload.calls[0].resolve({ newsletterId: 1, status: 'PENDING' });
  await screen.runner.flush();
  assert.equal(screen.api.status.calls.length, 0);
  screen.api.upload.calls[1].resolve({ newsletterId: 2, status: 'PENDING' });
  await screen.runner.flush();
  assert.equal(screen.api.status.calls[0].args[0], 2);
  screen.api.status.calls[0].resolve(snapshot('PROCESSING'));
  await screen.runner.flush();
  assert.equal(screen.result.newsletterId, 2);
});

test('resume input uses resume instead of uploading and FAILED retries use the analysis endpoint', async () => {
  const screen = setup({ photoUris: [], resumeNewsletterId: 9 });
  assert.equal(screen.api.upload.calls.length, 0);
  assert.equal(screen.api.resume.calls[0].args[0], 9);
  screen.api.resume.calls[0].resolve({ newsletterId: 9, status: 'PROCESSING' });
  await screen.runner.flush();
  screen.api.status.calls[0].resolve(snapshot('FAILED', { canRetry: true }));
  await screen.runner.flush();
  assert.equal(screen.result.phase, 'failed');
  assert.equal(screen.interval(), false);
  const retry = screen.result.retry();
  assert.equal(screen.api.retry.calls[0].args[0], 9);
  screen.api.retry.calls[0].resolve({ newsletterId: 9, status: 'PROCESSING' });
  await screen.runner.flush();
  screen.api.status.calls[1].resolve(snapshot('PROCESSING'));
  await retry;
  await screen.runner.flush();
  assert.equal(screen.result.phase, 'processing');
});

test('non-retryable analysis and pause flags block retained action callbacks', async () => {
  const screen = setup();
  await start(screen, snapshot('FAILED', { canRetry: false }));
  await screen.result.retry();
  await screen.result.skipPage();
  assert.equal(screen.result.error.retryable, false);
  assert.equal(screen.api.retry.calls.length, 0);
  const poll = screen.poll();
  screen.api.status.calls[1].resolve(snapshot('PAUSED', { retryable: false, skippable: false }));
  await poll;
  await screen.runner.flush();
  await screen.result.retry();
  await screen.result.skipPage();
  assert.equal(screen.api.resume.calls.length + screen.api.skip.calls.length, 0);
});

[403, 503].forEach((status) => {
  test(`status HTTP ${status} stops polling and exposes the correct retry policy`, async () => {
    const screen = setup();
    screen.api.upload.calls[0].resolve({ newsletterId: 1, status: 'PENDING' });
    await screen.runner.flush();
    screen.api.status.calls[0].reject(Object.assign(new Error('Status failed'), { status }));
    await screen.runner.flush();
    assert.equal(screen.result.phase, 'error');
    assert.equal(screen.interval(), false);
    assert.equal(screen.result.error.retryable, status === 503);
    const retry = screen.result.retry();
    if (status === 503) {
      assert.equal(screen.api.status.calls.length, 2);
      screen.api.status.calls[1].resolve(snapshot('PROCESSING'));
    }
    await retry;
    await screen.runner.flush();
    assert.equal(screen.api.resume.calls.length, 0);
    assert.equal(screen.api.retry.calls.length, 0);
    assert.equal(screen.api.status.calls.length, status === 503 ? 2 : 1);
  });
});

test('an upload failure exposes the original error without enabling a write retry', async () => {
  const screen = setup();
  const error = new Error('Upload failed');
  screen.api.upload.calls[0].reject(error);
  await screen.runner.flush();
  assert.equal(screen.result.phase, 'error');
  assert.equal(screen.result.error.cause, error);
  assert.equal(screen.result.error.kind, 'start');
  await screen.result.retry();
  assert.equal(screen.api.upload.calls.length, 1);
});

[403, 404, 503].forEach((status) => {
  test(`HTTP ${status} on refresh takes precedence over a cached completed result`, async () => {
    const screen = setup();
    await start(screen, snapshot('COMPLETED'));
    const pending = screen.poll().catch(() => {});
    const cause = Object.assign(new Error('Status failed'), { status });
    screen.api.status.calls[1].reject(cause);
    await pending;
    await screen.runner.flush();
    assert.equal(screen.result.phase, 'error');
    assert.equal(screen.result.error.kind, 'status');
    assert.equal(screen.result.error.cause, cause);
    assert.equal(screen.result.error.retryable, status === 503);
    if (status === 503) {
      const retry = screen.result.retry();
      screen.runner.render();
      assert.equal(screen.result.phase, 'error');
      assert.equal(screen.result.action, 'retry');
      assert.equal(screen.result.error, null);
      screen.api.status.calls[2].resolve(snapshot('COMPLETED'));
      await retry;
      await screen.runner.flush();
      assert.equal(screen.result.phase, 'completed');
    }
  });
});

[403, 503].forEach((status) => {
  test(`HTTP ${status} on refresh replaces an earlier action error and determines retry permissions`, async () => {
    const screen = setup();
    await start(screen);
    const write = screen.result.retry();
    screen.api.resume.calls[0].reject(new Error('Network failed'));
    await write;
    await screen.runner.flush();
    assert.equal(screen.result.error.kind, 'action');
    const read = screen.poll().catch(() => {});
    const cause = Object.assign(new Error('Status failed'), { status });
    screen.api.status.calls[1].reject(cause);
    await read;
    await screen.runner.flush();
    assert.equal(screen.result.error.kind, 'status');
    assert.equal(screen.result.error.cause, cause);
    assert.equal(screen.result.error.retryable, status === 503);
    assert.equal(screen.result.canRetry, status === 503);
    assert.equal(screen.result.canSkip, false);
    const retry = screen.result.retry();
    if (status === 503) screen.api.status.calls[2].resolve(snapshot('PROCESSING'));
    await retry;
    assert.equal(screen.api.status.calls.length, status === 503 ? 3 : 2);
    assert.equal(screen.api.resume.calls.length, 1);
  });
});

test('equal input values with a new photo array preserve the current snapshot and pending action', async () => {
  const screen = setup();
  await start(screen);
  const pending = screen.result.retry();
  screen.open({ photoUris: ['first.jpg'], childId: 1 });
  assert.equal(screen.result.newsletterId, 1);
  assert.equal(screen.result.phase, 'paused');
  assert.equal(screen.result.action, 'retry');
  await screen.runner.flush();
  assert.equal(screen.api.status.calls.length, 1);
  assert.equal(screen.api.upload.calls.length, 1);
  assert.equal(screen.result.action, 'retry');
  screen.api.resume.calls[0].resolve({ newsletterId: 1, status: 'PROCESSING' });
  await screen.runner.flush();
  screen.api.status.calls[1].resolve(snapshot('PROCESSING'));
  await pending;
  await screen.runner.flush();
  assert.equal(screen.result.action, null);
});

test('a failed post-command status read retries only GET and does not replay the successful write', async () => {
  const screen = setup();
  await start(screen);
  const pending = screen.result.retry();
  screen.api.resume.calls[0].resolve({ newsletterId: 1, status: 'PROCESSING' });
  await screen.runner.flush();
  screen.api.status.calls[1].reject(Object.assign(new Error('Unavailable'), { status: 503 }));
  await pending;
  await screen.runner.flush();
  assert.equal(screen.result.error.kind, 'status');
  assert.equal(screen.result.error.retryable, true);
  const retry = screen.result.retry();
  assert.equal(screen.api.resume.calls.length, 1);
  assert.equal(screen.api.status.calls.length, 3);
  screen.api.status.calls[2].resolve(snapshot('COMPLETED'));
  await retry;
  await screen.runner.flush();
  assert.equal(screen.result.phase, 'completed');
});

test('returning while a write is pending keeps commands locked until the current status is refreshed', async () => {
  const screen = setup();
  await start(screen);
  const pending = screen.result.retry();
  screen.runner.blur();
  screen.runner.focus();
  await screen.runner.flush();
  assert.equal(screen.api.upload.calls.length, 1);
  assert.equal(screen.result.action, 'retry');
  await screen.result.skipPage();
  await screen.result.retry();
  assert.equal(screen.api.resume.calls.length, 1);
  assert.equal(screen.api.skip.calls.length, 0);
  screen.api.resume.calls[0].resolve({ newsletterId: 1, status: 'PROCESSING' });
  await pending;
  await screen.runner.flush();
  // Focus restoration may already have started a status request. Reconciliation replaces it.
  const read = screen.api.status.calls[screen.api.status.calls.length - 1];
  assert.equal(screen.result.action, 'retry');
  await screen.result.skipPage();
  assert.equal(screen.api.skip.calls.length, 0);
  read.resolve(snapshot('PROCESSING'));
  await screen.runner.flush();
  assert.equal(screen.result.action, null);
  assert.equal(screen.result.phase, 'processing');
});

test('a pre-command status read is cancelled and cannot overwrite the fresh result', async () => {
  const screen = setup();
  await start(screen);
  const oldRead = screen.poll().catch(() => {});
  const oldSignal = screen.api.status.calls[1].args[1];
  const pending = screen.result.retry();
  screen.api.resume.calls[0].resolve({ newsletterId: 1, status: 'PROCESSING' });
  await screen.runner.flush();
  assert.equal(oldSignal.aborted, true);
  assert.equal(screen.api.status.calls.length, 3);
  screen.api.status.calls[2].resolve(snapshot('COMPLETED'));
  await pending;
  await oldRead;
  screen.api.status.calls[1].resolve(paused());
  await screen.runner.flush();
  assert.equal(screen.result.phase, 'completed');
});

test('changing the document cancels its in-flight status signal and ignores its completion', async () => {
  const screen = setup();
  screen.api.upload.calls[0].resolve({ newsletterId: 1, status: 'PENDING' });
  await screen.runner.flush();
  const signal = screen.api.status.calls[0].args[1];
  screen.open({ photoUris: ['second.jpg'] });
  assert.equal(signal.aborted, true);
  screen.api.status.calls[0].resolve(snapshot('COMPLETED'));
  await screen.runner.flush();
  assert.equal(screen.result.status, undefined);
  assert.equal(screen.result.newsletterId, null);
  assert.equal(screen.result.phase, 'starting');
});

const relatedQuery = (screen) => {
  const api = queuedApi();
  screen.runtime.observe({
    ...screen.runtime
      .load('src/query/options.ts')
      .serverOptions(screen.runtime.scope(), 'summary', [1], api.request),
    initialData: { old: true },
    staleTime: Infinity,
  });
  return api;
};

['upload', 'resume'].forEach((endpoint) => {
  test(`a delayed ${endpoint} response cannot overwrite a newer shared status read`, async () => {
    const screen = setup(
      endpoint === 'resume' ? { photoUris: [], resumeNewsletterId: 1 } : undefined,
      { realHooks: true }
    );
    await waitFor(screen, () => screen.api[endpoint].calls.length === 1);
    const related = relatedQuery(screen);
    screen.api[endpoint].calls[0].resolve({ newsletterId: 1, status: 'PROCESSING' });
    await waitFor(screen, () => related.calls.length === 1);
    const view = screen.runtime.observe(
      screen.runtime
        .load('src/query/options.ts')
        .serverOptions(screen.runtime.scope(), 'newsletterStatus', [1], screen.api.status.request)
    );
    assert.equal(screen.api.status.calls.length, 1);
    screen.api.status.calls[0].resolve(snapshot('COMPLETED'));
    await waitFor(screen, () => view.result.data?.status === 'COMPLETED');
    const key = screen.runtime.key('newsletterStatus', 1);
    const completed = screen.runtime.client.getQueryData(key);
    const updatedAt = screen.runtime.client.getQueryState(key).dataUpdatedAt;
    related.calls[0].resolve({ refreshed: true });
    await waitFor(screen, () => screen.result.newsletterId === 1);
    assert.equal(screen.runtime.client.getQueryData(key), completed);
    assert.equal(screen.runtime.client.getQueryState(key).dataUpdatedAt, updatedAt);
    assert.equal(screen.result.status.status, 'COMPLETED');
    assert.equal(screen.result.status.progressPercent, 100);
    assert.equal(screen.result.phase, 'completed');
  });
});

test('production upload mutation waits for related cache refresh across blur and focus without sending twice', async () => {
  const screen = setup(undefined, { realHooks: true });
  await waitFor(screen, () => screen.api.upload.calls.length === 1);
  const related = relatedQuery(screen);
  screen.api.upload.calls[0].resolve({ newsletterId: 1, status: 'PENDING' });
  await waitFor(screen, () => related.calls.length === 1);
  assert.equal(screen.result.phase, 'starting');
  assert.equal(screen.result.newsletterId, null);
  assert.equal(screen.api.status.calls.length, 0);
  screen.runner.blur();
  screen.runner.focus();
  await screen.runner.flush();
  assert.equal(screen.api.upload.calls.length, 1);
  related.calls[0].resolve({ refreshed: true });
  await waitFor(screen, () => screen.api.status.calls.length === 1);
  screen.api.status.calls[0].resolve(snapshot('PROCESSING'));
  await waitFor(screen, () => screen.result.phase === 'processing');
  assert.equal(screen.api.upload.calls.length, 1);
});

test('production command mutation holds its lock until invalidation and the fresh status read finish', async () => {
  const screen = setup(undefined, { realHooks: true });
  await start(screen);
  const related = relatedQuery(screen);
  const pending = screen.result.retry();
  await waitFor(screen, () => screen.api.resume.calls.length === 1);
  screen.api.resume.calls[0].resolve({ newsletterId: 1, status: 'PROCESSING' });
  await waitFor(screen, () => related.calls.length === 1);
  assert.equal(screen.result.action, 'retry');
  assert.equal(screen.api.status.calls.length, 1);
  await screen.result.skipPage();
  await screen.result.retry();
  assert.equal(screen.api.resume.calls.length, 1);
  assert.equal(screen.api.skip.calls.length, 0);
  related.calls[0].resolve({ refreshed: true });
  await waitFor(screen, () => screen.api.status.calls.length === 2);
  assert.equal(screen.result.action, 'retry');
  screen.api.status.calls[1].resolve(snapshot('PROCESSING'));
  await pending;
  await screen.runner.flush();
  assert.equal(screen.result.phase, 'processing');
  assert.equal(screen.result.action, null);
});

['success', 'failure'].forEach((outcome) => {
  test(`production mutation ${outcome} after a document change cannot apply its delayed reconciliation`, async () => {
    const screen = setup(undefined, { realHooks: true });
    await start(screen);
    const related = relatedQuery(screen);
    const { retry } = screen.result;
    const pending = retry();
    await waitFor(screen, () => screen.api.resume.calls.length === 1);
    if (outcome === 'success')
      screen.api.resume.calls[0].resolve({ newsletterId: 1, status: 'PROCESSING' });
    else screen.api.resume.calls[0].reject(new Error('Old failure'));
    await waitFor(screen, () => related.calls.length === 1);
    assert.equal(screen.result.error, null);
    screen.open({ photoUris: ['second.jpg'], childId: 2 });
    await waitFor(screen, () => screen.api.upload.calls.length === 2);
    related.calls[0].resolve({ refreshed: true });
    await pending;
    await retry();
    await screen.runner.flush();
    assert.equal(screen.result.newsletterId, null);
    assert.equal(screen.result.status, undefined);
    assert.equal(screen.result.phase, 'starting');
    assert.equal(screen.result.action, null);
    assert.equal(screen.result.error, null);
    assert.equal(screen.api.resume.calls.length, 1);
    assert.equal(screen.api.status.calls.length, 1);
  });

  test(`returning during production mutation ${outcome} waits for reconciliation and ignores the old callback`, async () => {
    const screen = setup(undefined, { realHooks: true });
    await start(screen);
    const related = relatedQuery(screen);
    const pending = screen.result.retry();
    await waitFor(screen, () => screen.api.resume.calls.length === 1);
    if (outcome === 'success')
      screen.api.resume.calls[0].resolve({ newsletterId: 1, status: 'PROCESSING' });
    else screen.api.resume.calls[0].reject(new Error('Old failure'));
    await waitFor(screen, () => related.calls.length === 1);
    screen.runner.blur();
    screen.runner.focus();
    await screen.runner.flush();
    assert.equal(screen.result.action, 'retry');
    await screen.result.skipPage();
    assert.equal(screen.api.skip.calls.length, 0);
    related.calls[0].resolve({ refreshed: true });
    await pending;
    await waitFor(screen, () => screen.api.status.calls.length >= 3);
    const current = screen.api.status.calls[screen.api.status.calls.length - 1];
    assert.equal(screen.result.action, 'retry');
    current.resolve(outcome === 'success' ? snapshot('PROCESSING') : paused());
    await waitFor(screen, () => screen.result.action === null);
    assert.equal(screen.result.error, null);
    assert.equal(screen.result.phase, outcome === 'success' ? 'processing' : 'paused');
    assert.equal(screen.api.resume.calls.length, 1);
    assert.equal(screen.api.upload.calls.length, 1);
  });
});

test('session change during production mutation reconciliation suppresses old errors and cache writes', async () => {
  const screen = setup(undefined, { realHooks: true });
  await start(screen);
  const related = relatedQuery(screen);
  const pending = screen.result.retry();
  await waitFor(screen, () => screen.api.resume.calls.length === 1);
  screen.api.resume.calls[0].resolve({ newsletterId: 1, status: 'PROCESSING' });
  await waitFor(screen, () => related.calls.length === 1);
  screen.runtime.session.invalidateSession();
  const key = screen.runtime.key('summary', 1);
  screen.runtime.client.setQueryData(key, { currentSession: true });
  await pending;
  related.calls[0].resolve({ oldSession: true });
  await screen.runner.flush();
  assert.equal(screen.result.phase, 'idle');
  assert.equal(screen.result.error, null);
  assert.equal(screen.api.status.calls.length, 1);
  assert.equal(screen.runtime.client.getQueryData(key).currentSession, true);
});

test('automatic retries and processing buttons share transient error classification', () => {
  const screen = setup();
  const { isTransientQueryError: classify } = screen.runtime.load('src/query/state.ts');
  const { retry } = screen.runtime.defaults.queries;
  [
    [new Error('Offline'), true],
    [Object.assign(new Error('Request timeout'), { status: 408 }), true],
    [Object.assign(new Error('Rate limited'), { status: 429 }), true],
    [Object.assign(new Error('Unavailable'), { code: 'NL5031' }), true],
    [new axios.AxiosError('Unavailable', undefined, undefined, undefined, { status: 503 }), true],
    [Object.assign(new Error('Forbidden'), { status: 403 }), false],
    [Object.assign(new Error('Invalid'), { code: 'NL4002' }), false],
    [Object.assign(new Error('Logged out'), { status: 503, code: 'UNAUTHORIZED' }), false],
    [new axios.CanceledError('Cancelled'), false],
  ].forEach(([error, expected]) => {
    assert.equal(classify(error), expected);
    assert.equal(retry(0, error), expected);
    assert.equal(retry(2, error), false);
  });
});

[403, 503].forEach((httpStatus) => {
  test(`automatic retries of status HTTP ${httpStatus} obey the shared bounded policy`, async () => {
    const screen = setup(undefined, { automaticRetry: true });
    screen.api.upload.calls[0].resolve({ newsletterId: 1, status: 'PENDING' });
    await screen.runner.flush();
    const count = httpStatus === 503 ? 3 : 1;
    const failNext = async (index) => {
      assert.equal(screen.api.status.calls.length, index + 1);
      screen.api.status.calls[index].reject(
        Object.assign(new Error('Status failed'), { status: httpStatus })
      );
      await waitFor(screen, () =>
        index + 1 < count
          ? screen.api.status.calls.length === index + 2
          : screen.result.phase === 'error'
      );
      if (index + 1 < count) await failNext(index + 1);
    };
    await failNext(0);
    assert.equal(screen.result.phase, 'error');
    assert.equal(screen.api.status.calls.length, count);
    assert.equal(screen.interval(), false);
  });
});

const animationHarness = () => {
  const animations = [];
  class Value {
    constructor(value) {
      this.value = value;
    }

    setValue(value) {
      this.value = value;
    }

    interpolate() {
      return this.value;
    }
  }
  const animation = () => {
    const entry = {
      stopped: false,
      start(callback) {
        this.callback = callback;
      },
      stop() {
        this.stopped = true;
      },
    };
    animations.push(entry);
    return entry;
  };
  const runner = hookHarness('src/hooks/scan/useNewsletterProcessingAnimation.ts', {
    'react-native': {
      Animated: {
        Value,
        timing: animation,
        spring: animation,
        parallel: animation,
        sequence: animation,
        delay: animation,
        loop: animation,
      },
    },
  });
  cleanups.push(runner.unmount);
  return { runner, animations };
};

test('scan animation stops when paused and restarts when processing resumes', () => {
  const { runner, animations } = animationHarness();
  runner.render('first', 'processing', 30, 300);
  const scan = animations[1];
  assert.equal(scan.stopped, false);
  runner.render('first', 'paused', 30, 300);
  assert.equal(scan.stopped, true);
  runner.render('first', 'processing', 30, 300);
  const resumed = animations[animations.length - 1];
  assert.equal(resumed.stopped, false);
  runner.unmount();
  assert.equal(resumed.stopped, true);
});

test('a stopped completion animation cannot start a glow loop after switching documents', () => {
  const { runner, animations } = animationHarness();
  runner.render('first', 'completed', 100, 300);
  const complete = animations[animations.length - 1];
  runner.result.frameOpacity.setValue(1);
  runner.render('second', 'processing', 0, 300);
  assert.equal(complete.stopped, true);
  assert.equal(runner.result.frameOpacity.value, 0);
  assert.equal(runner.result.checkmarkScale.value, 0);
  const before = animations.length;
  complete.callback({ finished: true });
  assert.equal(animations.length, before);
});

test('analysis reports a paused OCR attempt once and finishes a successful retry separately', async () => {
  const screen = setup();
  await start(screen, { ...paused(), pausedReason: 'OCR_FAILED', totalPages: 5 });
  screen.runner.render();
  const retry = screen.result.retry();
  screen.api.resume.calls[0].resolve({ newsletterId: 1, status: 'PROCESSING' });
  await waitFor(screen, () => screen.api.status.calls.length === 2);
  screen.api.status.calls[1].resolve(snapshot('COMPLETED'));
  await retry;
  await waitFor(screen, () => screen.result.phase === 'completed');
  assert.deepEqual(
    screen.telemetry.map(({ name, outcome, trigger, scan_reason: reason }) =>
      name ? [outcome, trigger] : reason
    ),
    [['paused', undefined], 'ocr_failed', ['success', 'resume']]
  );
});

test('leaving during a poll cancels the measurement and ignores a late error', async () => {
  const screen = setup();
  await start(screen, snapshot('PROCESSING'));
  const pending = screen.poll().catch(() => {});
  await waitFor(screen, () => screen.api.status.calls.length === 2);
  screen.runner.blur();
  await screen.runner.flush();
  screen.api.status.calls[1].reject(new Error('private response payload'));
  await pending;
  assert.deepEqual(
    screen.telemetry.map(({ outcome }) => outcome),
    ['cancelled']
  );
});

['success', 'failed'].forEach((outcome) => {
  test(`returning to analysis measures ${outcome} without starting another upload`, async () => {
    const screen = setup(undefined, { realHooks: true });
    await start(screen, snapshot('PROCESSING'));
    screen.runner.blur();
    await screen.runner.flush();
    const previousReads = screen.api.status.calls.length;
    screen.runner.focus();
    await waitFor(screen, () => screen.api.status.calls.length > previousReads);
    const read = screen.api.status.calls.at(-1);
    if (outcome === 'success') read.resolve(snapshot('COMPLETED'));
    else read.reject(new Error('Status unavailable'));
    await waitFor(
      screen,
      () => screen.result.phase === (outcome === 'success' ? 'completed' : 'error')
    );
    assert.equal(screen.api.upload.calls.length, 1);
    assert.deepEqual(
      screen.telemetry.map(({ outcome: status, scan_stage: stage }) => status ?? stage),
      outcome === 'success' ? ['cancelled', 'success'] : ['cancelled', 'failed', 'status']
    );
  });
});

test('replaying effects keeps the current analysis measurement and upload', async () => {
  const screen = setup();
  await start(screen, snapshot('PROCESSING'));
  screen.runner.replayEffects();
  await screen.runner.flush();
  assert.deepEqual(screen.telemetry, []);
  assert.equal(screen.api.upload.calls.length, 1);

  const pending = screen.poll();
  screen.api.status.calls.at(-1).resolve(snapshot('COMPLETED'));
  await pending;
  await waitFor(screen, () => screen.result.phase === 'completed');
  assert.deepEqual(
    screen.telemetry.map(({ outcome }) => outcome),
    ['success']
  );
});

test('session invalidation closes a pending analysis measurement once', async () => {
  const screen = setup();
  await start(screen, snapshot('PROCESSING'));
  screen.runtime.session.invalidateSession();
  await screen.runner.flush();
  screen.runner.unmount();
  assert.deepEqual(
    screen.telemetry.map(({ outcome }) => outcome),
    ['cancelled']
  );
});
