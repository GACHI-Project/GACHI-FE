/* eslint-env node */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const axios = require('axios');
const { hookHarness, queuedApi } = require('./helpers/hookHarness.cjs');

const scrub = (value) => JSON.parse(JSON.stringify(value));
const secret = 'private-document-and-token';
const captureRuntime = () => {
  const spans = [];
  const errors = [];
  const listeners = new Set();
  let version = 1;
  let now = 0;
  return {
    spans,
    errors,
    advance: (ms) => {
      now += ms;
    },
    performance: { now: () => now },
    invalidate: () => {
      version += 1;
      listeners.forEach((listener) => listener());
    },
    sentry: {
      getClient: () => ({ getDsn: () => 'test-dsn' }),
      startInactiveSpan: (options) => ({
        end: (at) =>
          spans.push({ ...options, duration: Math.round((at - options.startTime) * 1000) }),
      }),
      captureException: (error, context) => errors.push({ error, context }),
    },
    session: {
      getSessionVersion: () => version,
      isCurrentSession: (value) => version === value,
      subscribeSession: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
  };
};

const setup = (file, exportName, extra = {}) => {
  const runtime = captureRuntime();
  const runner = hookHarness(
    file,
    (react, focused) => ({
      axios,
      '@sentry/react-native': runtime.sentry,
      'expo-application': {},
      '@react-navigation/native': { useIsFocused: focused },
      '../../query/hooks': { useSessionScope: () => ({ authenticated: true, version: 1 }) },
      '../../utils/authSession': runtime.session,
      '../utils/authSession': runtime.session,
      ...extra,
    }),
    {
      performance: runtime.performance,
      FormData: class FormData {
        fields = [];

        append(...field) {
          this.fields.push(field);
        }
      },
    },
    exportName,
    ['src/observability/scan.ts', 'src/api/errors.ts', 'src/utils/scanFileSize.ts']
  );
  return { ...runtime, runner };
};

test('error payload only includes allowed tags and symbolication metadata', () => {
  const { runner } = setup('src/observability/sentry.ts', 'filterScanError');
  runner.render({
    tags: { scan_stage: 'upload', scan_reason: 'network', token: secret },
    user: { id: secret },
    request: { headers: { authorization: secret }, data: secret },
    extra: { document: secret },
    breadcrumbs: [{ message: secret }],
    exception: {
      values: [
        {
          value: secret,
          stacktrace: {
            frames: [
              { filename: `app:///index.android.bundle?${secret}`, colno: 420, vars: { secret } },
            ],
          },
        },
      ],
    },
    debug_meta: {
      images: [
        {
          type: 'sourcemap',
          debug_id: '6dff23e4-e69d-481f-be7e-9fe9fd72d7ea',
          code_file: `app:///index.android.bundle#${secret}`,
        },
      ],
    },
  });
  const result = scrub(runner.result);
  assert.ok(!JSON.stringify(result).includes(secret));
  assert.equal(result.platform, 'javascript');
  assert.deepEqual(result.tags, { scan_stage: 'upload', scan_reason: 'network' });
  assert.equal(result.debug_meta.images[0].debug_id, '6dff23e4-e69d-481f-be7e-9fe9fd72d7ea');
  assert.equal(result.debug_meta.images[0].code_file, 'app:///index.android.bundle');
  assert.equal(result.exception.values[0].stacktrace.frames[0].colno, 420);
  runner.render({ tags: { scan_stage: secret, scan_reason: 'network' } });
  assert.equal(runner.result, null);
});

test('transaction filter drops child spans, query metadata, and nonnumeric sizes', () => {
  const { runner } = setup('src/observability/sentry.ts', 'filterScanTransaction');
  runner.render({
    transaction: secret,
    tags: { user: secret },
    spans: [{ description: secret }],
    request: { data: secret },
    contexts: {
      trace: {
        trace_id: 'trace',
        span_id: 'span',
        op: 'scan.compression',
        data: {
          outcome: 'success',
          source: 'gallery',
          pageCount: 5,
          inputBytes: secret,
          outputBytes: 1024,
          extra: secret,
        },
      },
    },
  });
  const result = scrub(runner.result);
  assert.ok(!JSON.stringify(result).includes(secret));
  assert.equal(result.transaction, 'scan.compression');
  assert.deepEqual(result.contexts.trace.data, {
    outcome: 'success',
    source: 'gallery',
    pageCount: 5,
    outputBytes: 1024,
  });
  runner.render({ contexts: { trace: { op: 'navigation', data: { outcome: 'success' } } } });
  assert.equal(runner.result, null);
});

test('gallery batch metrics count all selected files while results stay in selection order', async () => {
  const manipulation = queuedApi();
  const contextsReleased = [];
  const imagesReleased = [];
  const sizes = { first: 100, second: 200, smallFirst: 50, smallSecond: 75 };
  const { runner, spans, errors, advance } = setup('src/utils/scanImage.ts', 'pickGalleryImages', {
    'expo-image-picker': {
      requestMediaLibraryPermissionsAsync: async () => ({ status: 'granted' }),
      launchImageLibraryAsync: async () => ({
        assets: ['first', 'second', 'third', 'fourth', 'fifth'].map((uri) => ({ uri })),
      }),
    },
    'expo-image-manipulator': {
      ImageManipulator: {
        manipulate: (uri) => ({
          resize: (size) => {
            assert.equal(size.width, 2048);
            return {
              renderAsync: async () => {
                const result = await manipulation.request(uri);
                return {
                  saveAsync: async (options) => {
                    assert.equal(options.compress, 0.85);
                    assert.equal(options.format, 'jpeg');
                    if (result instanceof Error) throw result;
                    return result;
                  },
                  release: () => imagesReleased.push(uri),
                };
              },
            };
          },
          release: () => contextsReleased.push(uri),
        }),
      },
      SaveFormat: { JPEG: 'jpeg' },
    },
    'expo-file-system': {
      File: function File(uri) {
        this.size = sizes[uri];
      },
    },
  });
  runner.render(2);
  const picked = runner.result;
  await runner.flush();
  assert.equal(manipulation.calls.length, 2);
  manipulation.calls[1].resolve({ uri: 'smallSecond' });
  advance(50);
  manipulation.calls[0].resolve({ uri: 'smallFirst' });
  assert.deepEqual(scrub(await picked), {
    status: 'picked',
    uris: ['smallFirst', 'smallSecond'],
    truncated: true,
  });
  assert.deepEqual(scrub(spans[0].attributes), {
    source: 'gallery',
    pageCount: 2,
    inputBytes: 300,
    outputBytes: 125,
    outcome: 'success',
  });
  assert.equal(spans[0].duration, 50);
  assert.equal(errors.length, 0);

  runner.render(5);
  const failed = runner.result;
  await runner.flush();
  manipulation.calls[2].reject(new Error(secret));
  manipulation.calls[3].resolve(new Error(secret));
  await assert.rejects(failed, { message: secret });
  assert.equal(manipulation.calls.length, 4);
  assert.equal(spans[1].attributes.outcome, 'failed');
  assert.equal(errors.length, 1);
  assert.equal(errors[0].error.message, 'Scan stage failed');
  assert.deepEqual(contextsReleased.sort(), ['first', 'first', 'second', 'second']);
  assert.deepEqual(imagesReleased.sort(), ['first', 'second', 'second']);

  runner.render(5);
  const batch = runner.result;
  await runner.flush();
  assert.equal(manipulation.calls.length, 6);
  manipulation.calls[5].resolve({ uri: 'smallSecond' });
  await runner.flush();
  assert.equal(manipulation.calls.length, 6);
  manipulation.calls[4].resolve({ uri: 'smallFirst' });
  await runner.flush();
  assert.equal(manipulation.calls.length, 8);
  assert.deepEqual(
    manipulation.calls.slice(6).map(({ args }) => args[0]),
    ['third', 'fourth']
  );
  manipulation.calls[6].resolve({ uri: 'smallThird' });
  manipulation.calls[7].resolve({ uri: 'smallFourth' });
  await runner.flush();
  assert.deepEqual(manipulation.calls[8].args, ['fifth']);
  manipulation.calls[8].resolve({ uri: 'smallFifth' });
  assert.deepEqual(scrub(await batch), {
    status: 'picked',
    uris: ['smallFirst', 'smallSecond', 'smallThird', 'smallFourth', 'smallFifth'],
    truncated: false,
  });
});

test('result display completes on first content layout and discards subsequent fetch errors', async () => {
  const { runner, spans, errors, advance } = setup(
    'src/hooks/scan/useScanResultMeasurement.ts',
    'default'
  );
  runner.render(1);
  advance(42);
  runner.result.onContentLayout();
  runner.result.onContentLayout();
  runner.result.onContentError(new Error(secret));
  runner.blur();
  await runner.flush();
  assert.equal(spans.length, 1);
  assert.equal(spans[0].duration, 42);
  assert.equal(spans[0].attributes.outcome, 'success');
  assert.equal(errors.length, 0);
});

test('leaving the result or invalidating the session closes pending telemetry without late errors', async () => {
  const { runner, spans, errors, invalidate } = setup(
    'src/hooks/scan/useScanResultMeasurement.ts',
    'default'
  );
  runner.render(1);
  runner.blur();
  const previous = runner.result;
  await runner.flush();
  previous.onContentError(new Error(secret));
  runner.focus();
  runner.render(2);
  invalidate();
  runner.result.onContentError(new Error(secret));
  assert.deepEqual(
    spans.map(({ attributes }) => attributes.outcome),
    ['cancelled', 'cancelled', 'cancelled']
  );
  assert.equal(errors.length, 0);
});

['success', 'failed'].forEach((outcome) => {
  test(`returning to the same result measures ${outcome} in a new visit`, async () => {
    const { runner, spans, errors, advance } = setup(
      'src/hooks/scan/useScanResultMeasurement.ts',
      'default'
    );
    runner.render(1);
    advance(10);
    runner.replayEffects();
    await runner.flush();
    assert.equal(spans.length, 0);
    const firstVisit = runner.result;
    advance(20);
    runner.blur();
    await runner.flush();

    advance(50);
    runner.focus();
    firstVisit.onContentError(new Error(secret));
    advance(15);
    if (outcome === 'success') runner.result.onContentLayout();
    else runner.result.onContentError(new Error(secret));
    assert.deepEqual(
      spans.map(({ attributes, duration }) => [attributes.outcome, duration]),
      [
        ['cancelled', 30],
        [outcome, 15],
      ]
    );
    assert.deepEqual(
      errors.map(({ context }) => context.tags.scan_stage),
      outcome === 'success' ? [] : ['result_display']
    );
  });
});

test('the result reports already laid-out content to a returning visit', () => {
  const content = { originalText: 'Example' };
  const jsx = (type, props) => ({ type, props });
  const runner = hookHarness('src/components/scan/result/FullDocTab.tsx', {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
    'react-native': { StyleSheet: { create: (styles) => styles }, View: 'View' },
    '../../../api/newsletter': { NewsletterApiError: Error },
    '../../../query/hooks': { useServerQuery: () => ({ data: content }) },
    '../../../types/language': {},
    '../../common/CenteredMessage': {},
    '../../common/QueryNotice': {},
    './FullDocPageSection': {},
    './PageImageViewerModal': {},
    './TextSection': {},
  });
  const notifications = [];
  runner.render({ newsletterId: 1, onContentLayout: () => notifications.push('first') });
  assert.deepEqual(notifications, []);
  runner.result.props.onLayout();
  runner.render({ newsletterId: 1, onContentLayout: () => notifications.push('return') });
  assert.deepEqual(notifications, ['first', 'return']);
  runner.unmount();
});

test('upload measures the transport and classifies failures without exposing response data', async () => {
  const post = queuedApi();
  const { runner, advance, spans, errors } = setup('src/api/newsletter.ts', 'uploadNewsletter', {
    './client': { apiClient: { post: post.request } },
    '../auth/session': {
      getAuthRequestConfig: async () => ({ headers: { Authorization: secret } }),
    },
    'expo-file-system': {
      File: function File() {
        this.size = 1024;
      },
    },
  });

  runner.render(['first.jpg', 'second.jpg'], 14);
  await runner.flush();
  assert.equal(post.calls[0].args[1].fields.length, 2);
  advance(250);
  post.calls[0].resolve({ data: { result: { newsletterId: 12, status: 'PENDING' } } });
  const uploaded = await runner.result;
  assert.equal(uploaded.newsletterId, 12);
  assert.equal(uploaded.responseReceivedAt, 250);
  assert.equal(spans[0].duration, 250);
  assert.deepEqual(scrub(spans[0].attributes), {
    pageCount: 2,
    inputBytes: 2048,
    outcome: 'success',
  });

  runner.render(['first.jpg']);
  await runner.flush();
  post.calls[1].reject(new axios.AxiosError(secret, 'ETIMEDOUT'));
  await assert.rejects(runner.result, { message: secret });
  assert.equal(spans[1].attributes.outcome, 'failed');
  assert.equal(errors[0].context.tags.scan_reason, 'timeout');
  assert.ok(!JSON.stringify(errors[0].context).includes(secret));

  runner.render(['first.jpg']);
  await runner.flush();
  post.calls[2].reject(new axios.CanceledError(secret));
  await assert.rejects(runner.result, { name: 'CanceledError' });
  assert.equal(spans[2].attributes.outcome, 'cancelled');
  assert.equal(errors.length, 1);
});

test('analysis duration includes the elapsed time before the mutation callback', () => {
  const { runner, spans, advance } = setup('src/observability/scan.ts', 'startScanMeasurement');
  advance(250);
  runner.render('analysis_wait', {}, 100);
  advance(300);
  runner.result('success');
  assert.equal(spans[0].duration, 450);
});

test('a Sentry listener throwing during session invalidation cannot stop subsequent subscribers', () => {
  const { runner, invalidate, session } = setup(
    'src/observability/scan.ts',
    'startScanMeasurement',
    {
      '@sentry/react-native': {
        getClient: () => ({ getDsn: () => 'test-dsn' }),
        startInactiveSpan: () => ({
          end: () => {
            throw new Error('span listener failed');
          },
        }),
      },
    }
  );
  runner.render('analysis_wait');
  let notified = false;
  session.subscribeSession(() => {
    notified = true;
  });
  invalidate();
  assert.equal(notified, true);
  assert.equal(runner.result('success'), false);
});
