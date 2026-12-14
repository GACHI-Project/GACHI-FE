/* eslint-env node */
const assert = require('node:assert/strict');
const { test, afterEach } = require('node:test');
const { InfiniteQueryObserver, onlineManager, QueryObserver } = require('@tanstack/react-query');
const { hookHarness, queuedApi } = require('./helpers/hookHarness.cjs');
const { queryRuntime } = require('./helpers/queryRuntime.cjs');

const runtimes = new Set();
const setup = (overrides) => {
  const runtime = queryRuntime(overrides);
  runtimes.add(runtime);
  return runtime;
};
afterEach(() => {
  onlineManager.setOnline(true);
  runtimes.forEach((runtime) => {
    runtime.client.unmount();
    runtime.dispose();
  });
  runtimes.clear();
});
const transient = () => Object.assign(new Error('Unavailable'), { status: 503 });
const t = (key) => key;
const elements = (tree, type) => {
  if (Array.isArray(tree)) return tree.flatMap((child) => elements(child, type));
  if (!tree || typeof tree !== 'object') return [];
  return [...(tree.type === type ? [tree] : []), ...elements(tree.props?.children, type)];
};
const ui = (r, prefix = '../../src/') => {
  class Value {
    constructor() {
      this.value = 0;
    }

    setValue(value) {
      this.value = value;
    }

    interpolate() {
      return this.value;
    }

    stopAnimation() {
      this.value = 0;
    }
  }
  const animation = () => ({ start: () => {}, stop: () => {} });
  const jsx = (type, props) => ({ type, props });
  return {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-i18next': { useTranslation: () => ({ t, i18n: { language: 'en' } }) },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
    '@expo/vector-icons': {},
    'react-native': {
      ...Object.fromEntries(
        [
          'View',
          'Text',
          'TextInput',
          'TouchableOpacity',
          'ScrollView',
          'FlatList',
          'Image',
          'Modal',
          'Pressable',
          'ActivityIndicator',
          'KeyboardAvoidingView',
          'TouchableWithoutFeedback',
        ].map((name) => [name, name])
      ),
      StyleSheet: { create: (styles) => styles, absoluteFill: {} },
      Platform: { OS: 'android' },
      useWindowDimensions: () => ({ width: 400, height: 800 }),
      Alert: { alert: () => {} },
      Keyboard: { addListener: () => ({ remove: () => {} }) },
      Animated: { Value, timing: animation, spring: animation, parallel: animation },
    },
    [`${prefix}constants/colors`]: r.load('src/constants/colors.ts'),
    [`${prefix}constants/fonts`]: r.load('src/constants/fonts.ts'),
    [`${prefix}constants/layout`]: r.load('src/constants/layout.ts'),
    [`${prefix}components/common/Header`]: { default: 'Header' },
    [`${prefix}components/common/QueryNotice`]: { default: 'QueryNotice' },
    [`${prefix}components/common/Button`]: { PrimaryButton: 'PrimaryButton' },
    [`${prefix}query/state`]: r.load('src/query/state.ts'),
  };
};

const calendarViews = (globals) => {
  const r = setup();
  const requests = {
    week: queuedApi(),
    day: queuedApi(),
    school: queuedApi(),
    markers: queuedApi(),
  };
  const { serverOptions } = r.load('src/query/options.ts');
  const observers = new Map();
  const getQuery = (domain, params, fetch, options = {}) => {
    const id = domain === 'calendar' ? params[0] : domain;
    const query = { ...serverOptions(r.scope(), domain, params, fetch), ...options };
    const observer = observers.get(id) ?? r.observe(query);
    if (observers.has(id)) {
      observer.setOptions(query);
    } else {
      observers.set(id, observer);
    }
    return observer.result;
  };
  const hookMocks = {
    '../../api/calendar': {
      fetchWeeklyEvents: requests.week.request,
      fetchDailyEvents: requests.day.request,
      fetchMonthlyMarkers: requests.markers.request,
    },
    '../../query/hooks': { useServerQuery: getQuery, useApiMutation: () => {} },
    '../../query/state': r.load('src/query/state.ts'),
    '../../utils/schoolSchedule': r.load('src/utils/schoolSchedule.ts'),
  };
  const events = hookHarness('src/hooks/calendar/useCalendarEvents.ts', {
    ...hookMocks,
    '../../query/checklists': {},
    '../../utils/calendarWeek': r.load('src/utils/calendarWeek.ts'),
  });
  const markers = hookHarness('src/hooks/calendar/useCalendarMarkers.ts', hookMocks);
  const viewMocks = {
    ...ui(r, '../../'),
    './WeekCalendar': { default: 'WeekCalendar' },
    './MonthCalendar': { default: 'MonthCalendar' },
    './SchoolScheduleRow': { default: 'SchoolScheduleRow' },
    './EventCard': { default: 'EventCard' },
    './CalendarQueryNotices': { default: 'CalendarQueryNotices' },
    './styles': { default: {} },
  };
  const week = hookHarness('src/components/calendar/WeekViewContent.tsx', viewMocks, globals);
  const month = hookHarness('src/components/calendar/MonthViewContent.tsx', viewMocks);
  const notices = hookHarness('src/components/calendar/CalendarQueryNotices.tsx', {
    ...ui(r, '../../'),
    '../common/QueryNotice': { default: 'QueryNotice' },
  });
  const today = '2030-06-02';
  const show = ({
    isWeekMode = true,
    selectedDate = today,
    selectedChildName,
    weekScroll,
  } = {}) => {
    const schoolQuery = getQuery('schoolSchedules', ['2030-06'], requests.school.request);
    const period = {
      isWeekMode,
      selectedDate,
      selectedChildName,
      commonHolidays: schoolQuery.data?.commonHolidays ?? [],
      schoolGroups: schoolQuery.data?.schoolSchedules ?? [],
    };
    const output = (isWeekMode ? week : month).render({
      ...events.render({ ...period, weekDates: [today] }),
      ...(isWeekMode
        ? { weekDates: [today] }
        : markers.render({ ...period, calendarMonth: { year: 2030, month: 5 } })),
      calendarMonth: { year: 2030, month: 5 },
      today,
      selectedDate,
      schoolQuery,
      expandedIds: new Set(),
      ...weekScroll,
    });
    const entries = elements(output, 'CalendarQueryNotices')[0];
    return { output, notices: elements(notices.render(entries.props), 'QueryNotice') };
  };
  return { r, requests, show, today };
};

test('weekly recovery respects a drag before recovery or before the scheduled scroll', async () => {
  const frames = [];
  const { r, requests, show, today } = calendarViews({
    requestAnimationFrame: (callback) => frames.push(callback),
  });
  let scrolls = 0;
  const shouldAutoScrollRef = { current: true };
  const weekScroll = {
    shouldAutoScrollRef,
    weekOffsetRef: { current: 0 },
    todayGroupY: { current: 80 },
    scrollRef: {
      current: {
        scrollTo: () => {
          scrolls += 1;
        },
      },
    },
    onCancelAutoScroll: () => {
      shouldAutoScrollRef.current = false;
    },
  };
  const list = () => elements(show({ weekScroll }).output, 'ScrollView')[0].props;
  list();
  requests.school.calls[0].resolve({
    commonHolidays: [{ date: today, eventName: 'School holiday' }],
    schoolSchedules: [],
  });
  requests.week.calls[0].reject(transient());
  await r.flush();
  list().onScrollBeginDrag?.();

  show({ weekScroll }).notices[0].props.onRetry();
  requests.week.calls[1].resolve({ days: [] });
  await r.flush();
  list().onContentSizeChange();
  assert.equal(frames.length, 0);

  shouldAutoScrollRef.current = true;
  list().onContentSizeChange();
  assert.equal(frames.length, 1);
  list().onScrollBeginDrag?.();
  frames.shift()();
  assert.equal(scrolls, 0);

  shouldAutoScrollRef.current = true;
  list().onContentSizeChange();
  frames.shift()();
  assert.equal(scrolls, 1);
});

test('simultaneous calendar failures give each retry button its own accessible name', async () => {
  const { r, requests, show } = calendarViews();
  show();
  requests.week.calls[0].reject(transient());
  requests.school.calls[0].reject(transient());
  await r.flush();

  const notice = hookHarness('src/components/common/QueryNotice.tsx', ui(r, '../../'));
  const buttons = show().notices.map(
    ({ props }) => elements(notice.render(props), 'TouchableOpacity')[0].props
  );
  assert.deepEqual(
    buttons.map((props) => props.accessibilityLabel),
    ['calendar.weeklyLoadFailed common.retry', 'calendar.schoolSchedulesLoadFailed common.retry']
  );
  buttons[1].onPress();
  assert.equal(requests.week.calls.length, 1);
  assert.equal(requests.school.calls.length, 2);
});

test('weekly failure keeps school rows and markers and retries only the selected week', async () => {
  const { r, requests, show, today } = calendarViews();
  const render = () => show({ selectedChildName: 'Jin' });
  const isEmpty = (tree) =>
    elements(tree, 'Text').some((node) => node.props.children === 'calendar.emptyWeek');
  const initial = render();
  assert.equal(initial.notices[0].props.loading, true);
  assert.equal(isEmpty(initial.output), false);

  requests.school.calls[0].resolve({
    commonHolidays: [{ date: today, eventName: 'School holiday' }],
    schoolSchedules: [],
  });
  requests.week.calls[0].reject(transient());
  await r.flush();

  const failed = render();
  assert.equal(isEmpty(failed.output), false);
  assert.equal(elements(failed.output, 'SchoolScheduleRow').length, 1);
  const calendar = elements(failed.output, 'WeekCalendar')[0];
  assert.equal(calendar.props.markedDates[today].dots[0].key, 'school');
  assert.equal(failed.notices.length, 1);
  assert.equal(failed.notices[0].props.message, 'calendar.weeklyLoadFailed');
  failed.notices[0].props.onRetry();
  failed.notices[0].props.onRetry();
  assert.equal(requests.week.calls.length, 2);
  assert.deepEqual(requests.week.calls[1].args.slice(0, 2), [today, 'Jin']);
  assert.equal(requests.school.calls.length, 1);
  assert.equal(requests.day.calls.length, 0);

  requests.week.calls[1].resolve({ days: [{ date: today, events: [{ eventId: 1 }] }] });
  await r.flush();
  const recovered = render();
  assert.equal(recovered.notices.length, 0);
  assert.equal(elements(recovered.output, 'SchoolScheduleRow').length, 1);
  assert.equal(elements(recovered.output, 'EventCard').length, 1);
});

test('daily retry follows the new date and child without waiting for monthly markers', async () => {
  const { r, requests, show, today } = calendarViews();
  show({ isWeekMode: false, selectedDate: today, selectedChildName: 'Jin' });
  const selectedDate = '2030-06-05';
  const render = () => show({ isWeekMode: false, selectedDate, selectedChildName: 'Sol' });
  render();
  requests.day.calls[0].resolve({ events: [{ eventId: 1 }] });
  requests.day.calls[1].reject(transient());
  requests.school.calls[0].resolve({ commonHolidays: [], schoolSchedules: [] });
  await r.flush();

  const failed = render();
  assert.equal(elements(failed.output, 'EventCard').length, 0);
  assert.equal(
    elements(failed.output, 'Text').some((node) => node.props.children === 'calendar.emptyDay'),
    false
  );
  const dailyNotice = failed.notices.find(
    (node) => node.props.message === 'calendar.dailyLoadFailed'
  );
  dailyNotice.props.onRetry();
  assert.deepEqual(requests.day.calls[2].args.slice(0, 2), [selectedDate, 'Sol']);
  assert.equal(requests.markers.calls.length, 2);
  assert.equal(requests.school.calls.length, 1);
  assert.equal(requests.week.calls.length, 0);

  requests.day.calls[2].resolve({ events: [{ eventId: 2 }] });
  await r.flush();
  const waitingForMarkers = render();
  assert.equal(waitingForMarkers.notices[0].props.loading, true);
  assert.equal(elements(waitingForMarkers.output, 'EventCard')[0].props.event.eventId, 2);

  requests.markers.calls[1].reject(transient());
  await r.flush();
  const recovered = render();
  assert.equal(elements(recovered.output, 'EventCard')[0].props.event.eventId, 2);
  assert.equal(recovered.notices.length, 1);
  assert.equal(recovered.notices[0].props.message, 'calendar.markersLoadFailed');
});

test('weekly refresh retains usable cached events and hides them when access is denied', async () => {
  const { r, requests, show, today } = calendarViews();
  show();
  requests.week.calls[0].resolve({ days: [{ date: today, events: [{ eventId: 1 }] }] });
  requests.school.calls[0].resolve({
    commonHolidays: [{ date: today, eventName: 'School holiday' }],
    schoolSchedules: [],
  });
  await r.flush();

  const refresh = r.client.invalidateQueries({
    queryKey: r.key('calendar', 'week', today, undefined),
    exact: true,
  });
  requests.week.calls[1].reject(transient());
  await refresh;
  const withCache = show();
  assert.equal(elements(withCache.output, 'EventCard').length, 1);
  assert.equal(withCache.notices[0].props.message, 'calendar.weeklyLoadFailed');

  withCache.notices[0].props.onRetry();
  requests.week.calls[2].reject(Object.assign(new Error('Forbidden'), { status: 403 }));
  await r.flush();
  const forbidden = show();
  assert.equal(elements(forbidden.output, 'EventCard').length, 0);
  assert.equal(elements(forbidden.output, 'SchoolScheduleRow').length, 1);
  assert.equal(forbidden.notices[0].props.onRetry, undefined);
});

test('weekly and daily empty states require successful event and school queries', async () => {
  const { r, requests, show } = calendarViews();
  const countsEmpty = ({ output }, key) =>
    elements(output, 'Text').some((node) => node.props.children === key);
  show();
  requests.week.calls[0].resolve({ days: [] });
  requests.school.calls[0].reject(transient());
  await r.flush();
  const failed = show();
  assert.equal(countsEmpty(failed, 'calendar.emptyWeek'), false);
  assert.equal(failed.notices[0].props.message, 'calendar.schoolSchedulesLoadFailed');
  failed.notices[0].props.onRetry();
  assert.equal(requests.week.calls.length, 1);
  requests.school.calls[1].resolve({ commonHolidays: [], schoolSchedules: [] });
  await r.flush();
  assert.equal(countsEmpty(show(), 'calendar.emptyWeek'), true);

  show({ isWeekMode: false });
  requests.day.calls[0].resolve({ events: [] });
  requests.markers.calls[0].resolve([]);
  await r.flush();
  const empty = show({ isWeekMode: false });
  assert.equal(countsEmpty(empty, 'calendar.emptyDay'), true);
  assert.equal(empty.notices.length, 0);
});

test('meal and timetable show a retryable error separately from loading and empty results', async () => {
  const r = setup();
  const meals = queuedApi();
  const timetables = queuedApi();
  const { serverOptions } = r.load('src/query/options.ts');
  const mealView = r.observe(serverOptions(r.scope(), 'meals', [], meals.request));
  const timetableView = r.observe(serverOptions(r.scope(), 'timetables', [], timetables.request));
  const content = hookHarness('src/components/meal-timetable/MealTimetableQueryContent.tsx', {
    ...ui(r, '../../'),
    '../common/QueryNotice': { default: 'QueryNotice' },
  });
  const show = (query) => content.render({ query, children: { type: 'Schedule', props: {} } });

  meals.calls[0].reject(transient());
  await r.flush();
  assert.equal(content.render({ query: timetableView.result }).props.loading, true);
  assert.equal(elements(show(mealView.result), 'Schedule').length, 0);
  const notice = elements(content.result, 'QueryNotice')[0];
  notice.props.onRetry();
  notice.props.onRetry();
  assert.equal(meals.calls.length, 2);
  assert.equal(timetables.calls.length, 1);

  meals.calls[1].resolve([]);
  await r.flush();
  assert.equal(elements(show(mealView.result), 'Schedule').length, 1);
  assert.equal(elements(content.result, 'QueryNotice').length, 0);
  assert.equal(content.render({ query: timetableView.result }).props.loading, true);

  timetables.calls[0].resolve(['math']);
  await r.flush();
  const refresh = timetableView.result.refetch();
  timetables.calls[1].reject(transient());
  await refresh;
  assert.equal(elements(show(timetableView.result), 'Schedule').length, 1);
  assert.equal(elements(content.result, 'QueryNotice')[0].props.message, 'common.refreshFailed');

  const forbidden = timetableView.result.refetch();
  timetables.calls[2].reject(Object.assign(new Error('Forbidden'), { status: 403 }));
  await forbidden;
  assert.equal(elements(show(timetableView.result), 'Schedule').length, 0);

  onlineManager.setOnline(false);
  const offline = r.observe(serverOptions(r.scope(), 'meals', ['tomorrow'], meals.request));
  content.render({ query: offline.result });
  assert.equal(content.result.props.message, 'common.waitingConnection');
  assert.equal(meals.calls.length, 2);
  content.unmount();
});

test('school detail preserves the selected child ID and passes the active tab query to its content', () => {
  const r = setup();
  const children = [
    { id: 1, name: 'Older' },
    { id: 2, name: 'Younger' },
  ];
  let childQuery = { data: children };
  let currentChild;
  const mealQuery = { data: [] };
  const timetableQuery = { data: [] };
  const view = hookHarness(
    'app/meal-timetable/index.tsx',
    {
      ...ui(r),
      '../../src/components/meal-timetable/MealTimetableQueryContent': { default: 'QueryContent' },
      '../../src/components/meal-timetable/MealTimeline': { default: 'MealTimeline' },
      '../../src/components/meal-timetable/TimetableGrid': { default: 'TimetableGrid' },
      '../../src/components/meal-timetable/styles': { default: {} },
      '../../src/query/resources': { useChildrenQuery: () => childQuery },
      '../../src/hooks/meal/useMealTimetable': {
        default: (_, child) => {
          currentChild = child;
          return { timetableByDay: [], mealsByDay: [], periodCount: 6, mealQuery, timetableQuery };
        },
      },
    },
    {},
    'default',
    ['src/hooks/meal/useSelectedChild.ts']
  );
  view.render();
  assert.equal(currentChild.id, 1);
  assert.equal(elements(view.result, 'QueryContent')[1].props.query, timetableQuery);
  const [olderTab, youngerTab, , mealTab] = elements(view.result, 'TouchableOpacity');
  assert.equal(olderTab.props.accessibilityState.selected, true);
  youngerTab.props.onPress();
  mealTab.props.onPress();
  view.render();
  assert.equal(currentChild.id, 2);
  assert.equal(elements(view.result, 'QueryContent')[1].props.query, mealQuery);

  childQuery = { data: [children[1], children[0]] };
  view.render();
  assert.equal(currentChild.id, 2);
  assert.equal(
    elements(view.result, 'TouchableOpacity')[0].props.accessibilityState.selected,
    true
  );
  childQuery = { data: [children[0]] };
  view.render();
  assert.equal(currentChild.id, 1);
  view.unmount();
});

test('a confirmed notification preference survives a failed profile reconciliation', async () => {
  const write = queuedApi();
  const fetch = queuedApi();
  const r = setup({ user: { updateNotificationPreference: write.request } });
  const { serverOptions } = r.load('src/query/options.ts');
  const view = r.observe({
    ...serverOptions(r.scope(), 'profile', [], fetch.request),
    initialData: { notificationPreference: 'ALL', notificationEnabled: true },
    staleTime: Infinity,
  });
  const pending = r
    .load('src/query/operations.ts')
    .executeSessionMutation(
      () => r.load('src/query/profile.ts').saveNotificationPreference('OFF'),
      ['profile']
    );
  await r.flush();
  write.calls[0].resolve();
  await r.flush();
  assert.equal(view.result.data.notificationPreference, 'OFF');
  fetch.calls[0].reject(transient());
  await pending;
  assert.equal(view.result.isRefetchError, true);
  assert.equal(view.result.data.notificationPreference, 'OFF');
  assert.equal(view.result.data.notificationEnabled, false);
});

test('notification settings expose an initial profile error and recover through retry', async () => {
  const r = setup();
  const fetch = queuedApi();
  const view = r.observe(
    r.load('src/query/options.ts').serverOptions(r.scope(), 'profile', [], fetch.request)
  );
  fetch.calls[0].reject(transient());
  await r.flush();
  const runner = hookHarness('app/profile/notification.tsx', {
    ...ui(r),
    axios: require('axios'),
    'expo-router': {},
    '../../src/components/common/Toggle': { default: 'Toggle' },
    '../../src/query/hooks': { useApiMutation: (fn) => fn },
    '../../src/query/profile': {},
    '../../src/query/resources': { useProfileQuery: () => view.result },
    '../../src/styles/profile/profileNotification': { default: {} },
  });
  runner.render();
  const notice = elements(runner.result, 'QueryNotice')[0];
  assert.ok(notice);
  assert.equal(elements(runner.result, 'Toggle').length, 0);
  notice.props.onRetry();
  await r.flush();
  assert.equal(fetch.calls.length, 2);
  fetch.calls[1].resolve({ notificationPreference: 'OFF' });
  await r.flush();
  runner.render();
  assert.equal(elements(runner.result, 'QueryNotice').length, 0);
  const toggle = elements(runner.result, 'Toggle')[0].props;
  assert.equal(toggle.disabled, false);
  assert.equal(toggle.value, false);
  runner.unmount();
});

const calendarSetup = () => {
  const patch = queuedApi();
  const post = queuedApi();
  const preview = queuedApi();
  const r = setup({
    calendar: { patchCalendarPreviewDates: patch.request, postCalendarEvents: post.request },
  });
  const { serverOptions } = r.load('src/query/options.ts');
  const view = r.observe({
    ...serverOptions(r.scope(), 'preview', [1], preview.request),
    initialData: [
      { tempEventId: 'event', extractedDate: '2026-11-21', startAt: '2026-11-21', endAt: null },
    ],
    staleTime: Infinity,
  });
  const detailKey = r.key('newsletter', 1);
  r.client.setQueryData(detailKey, { isCalendarRegistered: false });
  const run = () =>
    r
      .load('src/query/calendar.ts')
      .registerNewsletterCalendar(
        1,
        [{ tempEventId: 'event', title: 'Event', startAt: '2026-11-25', endAt: null }],
        [{ tempEventId: 'event', correctedDate: '2026-11-25' }]
      );
  return { r, patch, post, preview, view, detailKey, run };
};

test('calendar registration sends POST after PATCH without awaiting preview refetch', async () => {
  const { r, patch, post, preview, detailKey, run } = calendarSetup();
  const pending = run();
  patch.calls[0].resolve();
  await r.flush();
  assert.equal(post.calls.length, 1);
  assert.equal(preview.calls.length, 0);
  post.calls[0].resolve({ registeredCount: 1 });
  await pending;
  assert.equal(preview.calls.length, 1);
  assert.equal(r.client.getQueryState(detailKey).isInvalidated, true);
});

test('a failed calendar date PATCH never sends registration POST', async () => {
  const { patch, post, run } = calendarSetup();
  const pending = run();
  patch.calls[0].reject(transient());
  await assert.rejects(pending);
  assert.equal(post.calls.length, 0);
});

test('calendar POST failure keeps confirmed dates when preview reconciliation also fails', async () => {
  const { r, patch, post, preview, view, run } = calendarSetup();
  const pending = run();
  patch.calls[0].resolve();
  await r.flush();
  post.calls[0].reject(transient());
  await assert.rejects(pending);
  preview.calls[0].reject(transient());
  await r.flush();
  assert.equal(view.result.data[0].startAt, '2026-11-25');
  assert.equal(view.result.data[0].extractedDate, '2026-11-25');
});

test('calendar transaction cannot continue its POST after an account change', async () => {
  const { r, patch, post, run } = calendarSetup();
  const pending = run();
  r.session.invalidateSession();
  patch.calls[0].resolve();
  await assert.rejects(pending, { code: 'ERR_CANCELED' });
  assert.equal(post.calls.length, 0);
});

test('manual document pagination respects authentication and pending search debounce', async () => {
  const r = setup();
  let authenticated = true;
  let debounced = 'previous';
  let more = 0;
  const runner = hookHarness('src/hooks/document/useNewsletterList.ts', {
    '@react-navigation/native': { useIsFocused: () => true },
    '@tanstack/react-query': {
      useInfiniteQuery: () => ({
        fetchStatus: 'idle',
        hasNextPage: true,
        fetchNextPage: async () => {
          more += 1;
        },
      }),
    },
    '../../query/client': r.load('src/query/client.ts'),
    '../../query/options': r.load('src/query/options.ts'),
    '../../query/state': r.load('src/query/state.ts'),
    '../../query/hooks': {
      useSessionScope: () => ({ ...r.scope(), authenticated }),
      useDebouncedValue: () => debounced,
    },
  });
  runner.render(undefined, 'cached');
  await runner.result.loadMore();
  assert.equal(more, 0);
  debounced = 'cached';
  authenticated = false;
  runner.render(undefined, 'cached');
  await runner.result.loadMore();
  assert.equal(more, 0);
  authenticated = true;
  runner.render(undefined, 'cached');
  await runner.result.loadMore();
  assert.equal(more, 1);
  runner.unmount();
});

test('manual class names survive pending and failed refetches until a successful result excludes them', () => {
  const r = setup({ school: {} });
  const query = {
    data: [{ className: '1' }, { className: '2' }],
    isError: false,
    isSuccess: true,
    fetchStatus: 'fetching',
  };
  const updates = [];
  const runner = hookHarness(
    'src/components/child/ClassPicker.tsx',
    {
      ...ui(r, '../../'),
      '../../api/school': {},
      '../../query/hooks': { useServerQuery: () => query },
      '../../query/schools': r.load('src/query/schools.ts'),
      './childCardStyles': { default: {} },
    },
    {},
    'ClassPicker',
    ['src/hooks/child/useChildSchool.ts']
  );
  const props = {
    selectedSchool: { officeCode: 'O', schoolCode: 'S' },
    grade: 1,
    className: '3',
    onUpdate: (value) => updates.push(value),
  };
  runner.render(props);
  assert.equal(updates.length, 0);
  assert.equal(elements(runner.result, 'ActivityIndicator').length, 1);
  assert.ok(elements(runner.result, 'Text').some((text) => text.props.children === '3'));

  query.fetchStatus = 'paused';
  runner.render(props);
  assert.equal(updates.length, 0);
  assert.equal(elements(runner.result, 'ActivityIndicator').length, 0);
  assert.ok(elements(runner.result, 'Text').some((text) => text.props.children === '3'));
  assert.ok(
    elements(runner.result, 'Text').some(
      (text) => text.props.children === 'common.waitingConnection'
    )
  );
  const cachedChoices = elements(runner.result, 'TouchableOpacity');
  assert.equal(cachedChoices.length, 2);
  cachedChoices[0].props.onPress();
  assert.equal(updates.pop().className, '1');

  query.isError = true;
  query.isSuccess = false;
  query.fetchStatus = 'idle';
  runner.render(props);
  assert.equal(updates.length, 0);

  query.isError = false;
  query.isSuccess = true;
  runner.render(props);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].className, null);
  runner.unmount();
});

['refresh', 'initial', 'forbidden'].forEach((kind) => {
  test(`FAQ category distinguishes ${kind} errors while retaining only usable cache`, () => {
    const r = setup();
    let retries = 0;
    const query = {
      data: kind === 'initial' ? undefined : [{ faqId: 1, question: 'Question' }],
      error:
        kind === 'forbidden' ? Object.assign(new Error('Forbidden'), { status: 403 }) : transient(),
      isError: true,
      refetch: () => {
        retries += 1;
      },
    };
    const runner = hookHarness('app/guide/[category].tsx', {
      ...ui(r),
      'expo-router': { useLocalSearchParams: () => ({ categoryEnum: 'MEALS', category: 'Meals' }) },
      '../../src/api/schoolGuide': {},
      '../../src/components/guide/GuideFaqAnswer': { default: 'GuideFaqAnswer' },
      '../../src/query/hooks': { useServerQuery: () => query },
      '../../src/hooks/guide/useGuideFaqExpand': { default: () => ({ expandedId: null }) },
      '../../src/styles/guide/categoryScreen': { default: {} },
    });
    runner.render();
    const lists = elements(runner.result, 'FlatList');
    assert.equal(lists.length, kind === 'refresh' ? 1 : 0);
    if (lists.length) assert.equal(lists[0].props.data.length, 1);
    const notice = elements(runner.result, 'QueryNotice')[0];
    assert.ok(notice);
    notice.props.onRetry();
    assert.equal(retries, 1);
    runner.unmount();
  });
});

const guideQuestion = { faqId: 17, category: 'MEALS', question: 'Where do students eat?' };

const setupGuide = () => {
  const r = setup();
  const detail = queuedApi();
  const search = queuedApi();
  r.session.markSessionAuthenticated(r.session.getSessionVersion());
  const screen = hookHarness(
    'app/guide/index.tsx',
    (react, isFocused) => ({
      ...ui(r),
      '@react-navigation/native': { useIsFocused: isFocused },
      '@tanstack/react-query': {
        useQuery: (options, client) => {
          const [observer] = react.useState(() => new QueryObserver(client, options));
          const result = observer.getOptimisticResult({
            ...options,
            _optimisticResults: 'optimistic',
          });
          react.useEffect(() => observer.setOptions(options), [observer, options]);
          react.useEffect(() => observer.subscribe(() => {}), [observer]);
          return result;
        },
      },
      '../utils/authSession': r.session,
      './client': r.load('src/query/client.ts'),
      './options': r.load('src/query/options.ts'),
      '../../api/schoolGuide': {
        getSchoolGuideFaqs: search.request,
        getSchoolGuideFaqDetail: detail.request,
      },
      '../../src/components/guide/GuideFaqAnswer': { default: 'GuideFaqAnswer' },
      '../../src/hooks/guide/useGuideData': {
        default: () => ({ categories: [], popularFaqs: [guideQuestion], loading: false }),
      },
      '../../src/styles/guide/guideScreen': { default: {} },
    }),
    {},
    'default',
    [
      'src/hooks/guide/useGuideFaqExpand.ts',
      'src/hooks/guide/useGuideSearch.ts',
      'src/query/hooks.ts',
    ]
  );
  const openSearch = () =>
    elements(screen.render(), 'TouchableOpacity')
      .find((button) => button.props.accessibilityRole === 'search')
      .props.onPress();
  const changeSearch = (value) => {
    elements(screen.render(), 'TextInput')[0].props.onChangeText(value);
    return screen.render();
  };
  return { r, screen, detail, search, openSearch, changeSearch };
};

test('opening a popular FAQ loads its answer and retries a failed detail for the same FAQ', async () => {
  const { r, screen, detail, search } = setupGuide();
  const answer = hookHarness('src/components/guide/GuideFaqAnswer.tsx', {
    ...ui(r, '../../'),
    '../common/QueryNotice': { default: 'QueryNotice' },
  });
  const popularButton = () =>
    elements(screen.render(), 'TouchableOpacity').find((button) =>
      elements(button, 'Text').some((node) => node.props.children === guideQuestion.question)
    );
  const answerProps = () => elements(screen.render(), 'GuideFaqAnswer')[0].props;

  assert.equal(popularButton().props.accessibilityState.expanded, false);
  assert.equal(detail.calls.length, 0);
  popularButton().props.onPress();
  assert.equal(popularButton().props.accessibilityState.expanded, true);
  assert.equal(detail.calls[0].args[0], guideQuestion.faqId);
  assert.equal(answer.render(answerProps()).props.loading, true);

  detail.calls[0].reject(transient());
  await r.flush();
  const [error] = elements(answer.render(answerProps()), 'QueryNotice');
  assert.equal(error.props.message, 'guide.answerFailed');
  error.props.onRetry();
  error.props.onRetry();
  assert.equal(detail.calls.length, 2);
  assert.equal(detail.calls[1].args[0], guideQuestion.faqId);
  assert.equal(search.calls.length, 0);

  detail.calls[1].resolve({ ...guideQuestion, answer: 'In the cafeteria.' });
  await r.flush();
  assert.equal(
    elements(answer.render(answerProps()), 'Text')[0].props.children,
    'In the cafeteria.'
  );
  popularButton().props.onPress();
  assert.equal(elements(screen.render(), 'GuideFaqAnswer').length, 0);
  screen.unmount();
  answer.unmount();
});

test('FAQ search distinguishes blank input and a successful empty response', async () => {
  const { r, screen, search, openSearch, changeSearch } = setupGuide();
  openSearch();
  const texts = () => elements(screen.render(), 'Text').map((node) => node.props.children);

  changeSearch('   ');
  screen.runTimers();
  assert.ok(texts().includes('guide.searchHint'));
  assert.equal(search.calls.length, 0);

  assert.equal(elements(changeSearch(' absences '), 'QueryNotice')[0].props.loading, true);
  assert.equal(search.calls.length, 0);
  screen.runTimers();
  assert.equal(search.calls[0].args[0].search, 'absences');
  assert.ok(!texts().includes('guide.searchEmpty'));
  search.calls[0].resolve([]);
  await r.flush();
  assert.ok(texts().includes('guide.searchEmpty'));
  assert.equal(elements(screen.result, 'QueryNotice').length, 0);
  screen.unmount();
});

test('FAQ search focuses its mounted input and cancels pending focus when closed', () => {
  const { screen, openSearch } = setupGuide();
  let focuses = 0;
  const trackInput = () => {
    const [input] = elements(screen.render(), 'TextInput');
    input.props.ref.current = {
      focus: () => {
        focuses += 1;
      },
    };
  };

  openSearch();
  trackInput();
  elements(screen.result, 'TouchableOpacity')
    .find((button) =>
      elements(button, 'Text').some((node) => node.props.children === 'common.cancel')
    )
    .props.onPress();
  screen.render();
  screen.runTimers();
  assert.equal(focuses, 0);

  openSearch();
  trackInput();
  screen.runTimers();
  assert.equal(focuses, 1);
  screen.unmount();
});

test('FAQ search retries the active failed term and isolates a superseded request', async () => {
  const { r, screen, search, openSearch, changeSearch } = setupGuide();
  openSearch();
  const searchFor = (value) => {
    changeSearch(value);
    screen.runTimers();
  };

  searchFor('clubs');
  searchFor(' meals ');
  assert.equal(search.calls[0].args[1].aborted, true);
  search.calls[0].resolve([{ faqId: 22, question: 'An old search result' }]);
  search.calls[1].reject(transient());
  await r.flush();
  const [error] = elements(screen.render(), 'QueryNotice');
  assert.equal(error.props.message, 'guide.searchFailed');
  assert.ok(
    !elements(screen.result, 'Text').some((node) => node.props.children === 'guide.searchEmpty')
  );

  error.props.onRetry();
  error.props.onRetry();
  assert.deepEqual(
    search.calls.map((request) => request.args[0].search),
    ['clubs', 'meals', 'meals']
  );
  search.calls[2].resolve([guideQuestion]);
  await r.flush();
  const [list] = elements(screen.render(), 'FlatList');
  assert.equal(list.props.data[0], guideQuestion);
  assert.equal(list.props.ListHeaderComponent, null);
  screen.unmount();
});

[[], [guideQuestion]].forEach((cachedResults) => {
  test(`FAQ search refresh failure keeps the correct notice with ${cachedResults.length} cached results`, async () => {
    const { r, screen, search, openSearch, changeSearch } = setupGuide();
    openSearch();
    changeSearch('meals');
    screen.runTimers();
    search.calls[0].resolve(cachedResults);
    await r.flush();

    const refresh = r.client.refetchQueries({ type: 'active' });
    search.calls[1].reject(transient());
    await refresh;

    const tree = screen.render();
    const [list] = elements(tree, 'FlatList');
    const notice = list?.props.ListHeaderComponent ?? elements(tree, 'QueryNotice')[0];
    assert.equal(
      notice.props.message,
      cachedResults.length ? 'common.refreshFailed' : 'guide.searchFailed'
    );
    assert.equal(list?.props.data, cachedResults.length ? cachedResults : undefined);
    assert.ok(!elements(tree, 'Text').some((node) => node.props.children === 'guide.searchEmpty'));

    notice.props.onRetry();
    assert.equal(search.calls[2].args[0].search, 'meals');
    search.calls[2].resolve([guideQuestion]);
    await r.flush();
    assert.equal(elements(screen.render(), 'FlatList')[0].props.ListHeaderComponent, null);
    screen.unmount();
  });
});

['refresh', 'initial', 'forbidden'].forEach((kind) => {
  test(`recent documents preserve shortcuts only for a transient ${kind} failure`, () => {
    const r = setup();
    const query = {
      data:
        kind === 'initial'
          ? undefined
          : [
              {
                date: '2026-11-22',
                items: [{ newsletterId: 1, title: 'Saved notice', childName: 'Child' }],
              },
            ],
      error:
        kind === 'forbidden' ? Object.assign(new Error('Forbidden'), { status: 403 }) : transient(),
      refetch: () => {},
    };
    const runner = hookHarness('src/components/home/RecentDocs.tsx', {
      ...ui(r, '../../'),
      'expo-router': {},
      '../../api/newsletter': {},
      '../../query/hooks': { useServerQuery: () => query },
      '../common/QueryNotice': { default: 'QueryNotice' },
      './recentDocs.styles': { default: {} },
    });
    runner.render();
    const hasDocument = elements(runner.result, 'Text').some(
      (node) => node.props.children === 'Saved notice'
    );
    assert.equal(hasDocument, kind === 'refresh');
    assert.equal(elements(runner.result, 'QueryNotice').length, 1);
    runner.unmount();
  });
});

const documentScreen = (r, mocks, sourceFiles = []) =>
  hookHarness(
    'app/(tabs)/document.tsx',
    (react, isFocused) => ({
      ...ui(r),
      'expo-router': { useRouter: () => ({}) },
      '../../src/components/common/ChildFilterBar': { default: 'ChildFilterBar' },
      '../../src/components/document/DocumentCard': { default: 'DocumentCard' },
      '../../src/query/resources': { useChildrenQuery: () => ({ data: [] }) },
      '../../src/utils/date': { formatShortDate: () => 'Nov 22' },
      ...(typeof mocks === 'function' ? mocks(react, isFocused) : mocks),
    }),
    {},
    'default',
    sourceFiles
  );

const documentHasEmptyNotice = (tree) =>
  elements(tree, 'Text').some((node) => node.props.children === 'document.empty');

const scrollDocumentsToEnd = (tree) => {
  elements(tree, 'ScrollView')[0].props.onScroll({
    nativeEvent: {
      layoutMeasurement: { height: 400 },
      contentOffset: { y: 200 },
      contentSize: { height: 600 },
    },
  });
};

['initial', 'pagination', 'empty'].forEach((kind) => {
  test(`documents show the ${kind} state without confusing errors with an empty search`, () => {
    const r = setup();
    let retries = 0;
    const result = {
      visibleNewsletters:
        kind === 'pagination'
          ? [{ newsletterId: 1, title: 'Notice', status: 'COMPLETED', createdAt: '2026-11-22' }]
          : [],
      isEmpty: kind === 'empty',
      loadError: kind === 'initial',
      refreshError: kind === 'pagination',
      retry: async () => {
        retries += 1;
      },
    };
    const runner = documentScreen(r, {
      '../../src/hooks/document/useNewsletterList': { default: () => result },
    });
    runner.render();
    assert.equal(elements(runner.result, 'DocumentCard').length, kind === 'pagination' ? 1 : 0);
    assert.equal(documentHasEmptyNotice(runner.result), kind === 'empty');
    if (kind !== 'empty') {
      elements(runner.result, 'QueryNotice')[0].props.onRetry();
      assert.equal(retries, 1);
    }
    runner.unmount();
  });
});

const newsletter = (newsletterId, title = null, status = 'PROCESSING') => ({
  newsletterId,
  title,
  status,
  createdAt: '2026-11-22',
});

const documentPaginationScreen = (r) => {
  let debouncedSearch;
  const runner = documentScreen(
    r,
    (react, isFocused) => ({
      '@react-navigation/native': { useIsFocused: isFocused },
      '@tanstack/react-query': {
        useInfiniteQuery: (options, client) => {
          const subscribed = options.subscribed !== false;
          const defaults = client.defaultQueryOptions({
            ...options,
            _optimisticResults: subscribed ? 'optimistic' : undefined,
          });
          const [observer] = react.useState(() => new InfiniteQueryObserver(client, defaults));
          const result = observer.getOptimisticResult(defaults);
          react.useEffect(() => observer.setOptions(defaults), [observer, defaults]);
          react.useSyncExternalStore(
            react.useCallback(
              (notify) => {
                const unsubscribe = subscribed ? observer.subscribe(notify) : () => {};
                observer.updateResult();
                return unsubscribe;
              },
              [observer, subscribed]
            ),
            () => observer.getCurrentResult()
          );
          return result;
        },
      },
      '../../query/client': r.load('src/query/client.ts'),
      '../../query/hooks': {
        useSessionScope: () => ({ ...r.scope(), authenticated: true }),
        useDebouncedValue: () => debouncedSearch,
      },
      '../../query/options': r.load('src/query/options.ts'),
      '../../query/state': r.load('src/query/state.ts'),
    }),
    ['src/hooks/document/useNewsletterList.ts']
  );
  runner.render();
  return {
    runner,
    calls: r.calls.newsletters.calls,
    settleSearch: (search) => {
      debouncedSearch = search;
      runner.render();
    },
    respond: async (index, newsletters, totalCount) => {
      r.calls.newsletters.calls[index].resolve({ newsletters, totalCount });
      await r.flush();
      return runner.render();
    },
  };
};

test('documents load successive filtered pages without scrolling and stop at the first visible row', async () => {
  const screen = documentPaginationScreen(setup());
  const first = await screen.respond(0, [newsletter(1)], 5);
  assert.equal(screen.calls[1]?.args[0].page, 1);
  assert.equal(elements(first, 'ActivityIndicator').length, 1);
  assert.equal(documentHasEmptyNotice(first), false);

  await screen.respond(1, [newsletter(2)], 5);
  assert.equal(screen.calls[2]?.args[0].page, 2);
  const visible = await screen.respond(2, [newsletter(3, null, 'PAUSED')], 5);
  assert.equal(elements(visible, 'DocumentCard')[0].props.item.status, 'PAUSED');
  assert.equal(screen.calls.length, 3);

  scrollDocumentsToEnd(visible);
  scrollDocumentsToEnd(visible);
  assert.equal(screen.calls.length, 4);
  assert.equal(screen.calls[3].args[0].page, 3);
  const appended = await screen.respond(
    3,
    [newsletter(4, 'Next notice', 'COMPLETED'), newsletter(5)],
    5
  );
  assert.deepEqual(
    elements(appended, 'DocumentCard').map((node) => node.props.item.id),
    ['3', '4']
  );
  screen.runner.unmount();
});

test('documents show the empty state when the final page also contains only filtered rows', async () => {
  const screen = documentPaginationScreen(setup());
  await screen.respond(0, [newsletter(1)], 2);
  const settled = await screen.respond(1, [newsletter(2)], 2);
  assert.equal(documentHasEmptyNotice(settled), true);
  assert.equal(screen.calls.length, 2);
  screen.runner.unmount();
});

test('a failed automatic document page shows retry and resumes from the failed page', async () => {
  const r = setup();
  const screen = documentPaginationScreen(r);
  await screen.respond(0, [newsletter(1)], 3);
  screen.calls[1].reject(transient());
  await r.flush();
  const failed = screen.runner.render();
  assert.equal(documentHasEmptyNotice(failed), false);
  const [notice] = elements(failed, 'QueryNotice');
  assert.equal(notice.props.retryTestID, 'document-load-retry');
  assert.equal(screen.calls.length, 2);

  notice.props.onRetry();
  assert.equal(screen.calls[2]?.args[0].page, 1);
  await screen.respond(2, [newsletter(2)], 3);
  assert.equal(screen.calls[3]?.args[0].page, 2);
  const recovered = await screen.respond(3, [newsletter(3, 'Notice', 'COMPLETED')], 3);
  assert.equal(elements(recovered, 'DocumentCard')[0].props.item.title, 'Notice');
  assert.equal(elements(recovered, 'QueryNotice').length, 0);
  screen.runner.unmount();
});

test('a failed document refresh keeps scroll pagination available for cached visible rows', async () => {
  const r = setup();
  const screen = documentPaginationScreen(r);
  await screen.respond(0, [newsletter(1, 'Cached notice', 'COMPLETED')], 2);

  const refresh = r.client.invalidateQueries({ queryKey: r.key('newsletters') });
  assert.equal(screen.calls[1]?.args[0].page, 0);
  screen.calls[1].reject(transient());
  await refresh;
  const failed = screen.runner.render();
  assert.equal(elements(failed, 'DocumentCard').length, 1);
  assert.equal(elements(failed, 'QueryNotice')[0].props.message, 'common.refreshFailed');

  scrollDocumentsToEnd(failed);
  assert.equal(screen.calls[2]?.args[0].page, 1);
  const more = await screen.respond(2, [newsletter(2, 'Next notice', 'COMPLETED')], 2);
  assert.equal(elements(more, 'DocumentCard').length, 2);
  screen.runner.unmount();
});

test('a failed scroll-driven document page waits for retry and requests the same page', async () => {
  const r = setup();
  const screen = documentPaginationScreen(r);
  const visible = await screen.respond(0, [newsletter(1, 'Cached notice', 'COMPLETED')], 2);
  scrollDocumentsToEnd(visible);
  assert.equal(screen.calls[1]?.args[0].page, 1);
  screen.calls[1].reject(transient());
  await r.flush();

  const failed = screen.runner.render();
  scrollDocumentsToEnd(failed);
  assert.equal(screen.calls.length, 2);
  assert.equal(elements(failed, 'DocumentCard').length, 1);
  elements(failed, 'QueryNotice')[0].props.onRetry();
  assert.equal(screen.calls[2]?.args[0].page, 1);
  await screen.respond(2, [newsletter(2, 'Next notice', 'COMPLETED')], 2);
  screen.runner.unmount();
});

test('leaving the document tab cancels its page request when the last observer unsubscribes', async () => {
  const r = setup();
  const screen = documentPaginationScreen(r);
  const visible = await screen.respond(0, [newsletter(1, 'Cached notice', 'COMPLETED')], 2);
  scrollDocumentsToEnd(visible);
  assert.equal(screen.calls[1]?.args[0].page, 1);
  const pageSignal = screen.calls[1].args[1];

  screen.runner.blur();
  assert.equal(pageSignal.aborted, true);
  scrollDocumentsToEnd(screen.runner.result);
  assert.equal(screen.calls.length, 2);

  screen.runner.focus();
  assert.equal(screen.calls.length, 3);
  assert.equal(screen.calls[2]?.args[0].page, 0);
  const refreshed = await screen.respond(2, [newsletter(1, 'Refreshed notice', 'COMPLETED')], 2);
  assert.equal(elements(refreshed, 'DocumentCard')[0].props.item.title, 'Refreshed notice');
  screen.runner.unmount();
});

test('document focus invalidation reuses a page request kept active by another observer', async () => {
  const r = setup();
  const screen = documentPaginationScreen(r);
  const visible = await screen.respond(0, [newsletter(1, 'Cached notice', 'COMPLETED')], 2);
  const options = r.load('src/query/options.ts').newsletterListOptions(r.scope());
  const otherView = r.observe({ ...options, refetchOnMount: false }, true);
  const query = r.client.getQueryCache().find({ queryKey: options.queryKey });
  scrollDocumentsToEnd(visible);
  assert.equal(screen.calls[1]?.args[0].page, 1);
  const pageSignal = screen.calls[1].args[1];
  screen.runner.blur();
  assert.equal(query.getObserversCount(), 1);
  screen.runner.focus();
  assert.equal(query.getObserversCount(), 2);
  assert.equal(pageSignal.aborted, false);
  assert.equal(screen.calls.length, 2);
  const completed = await screen.respond(1, [newsletter(2, 'Next notice', 'COMPLETED')], 2);
  assert.equal(elements(completed, 'DocumentCard').length, 2);
  otherView.dispose();
  screen.runner.unmount();
});

test('an offline automatic document page waits for the connection without showing an empty list', async () => {
  const r = setup();
  r.client.mount();
  const screen = documentPaginationScreen(r);
  onlineManager.setOnline(false);
  await screen.respond(0, [newsletter(1)], 2);
  const paused = screen.runner.render();
  const [notice] = elements(paused, 'QueryNotice');
  assert.equal(notice.props.message, 'common.waitingConnection');
  assert.equal(documentHasEmptyNotice(paused), false);
  assert.equal(screen.calls.length, 1);

  onlineManager.setOnline(true);
  await r.flush();
  assert.equal(screen.calls[1]?.args[0].page, 1);
  const visible = await screen.respond(1, [newsletter(2, 'Notice', 'COMPLETED')], 2);
  assert.equal(elements(visible, 'DocumentCard').length, 1);
  assert.equal(elements(visible, 'QueryNotice').length, 0);
  screen.runner.unmount();
});

['search', 'child'].forEach((condition) => {
  test(`automatic document pagination restarts at page zero after a ${condition} change`, async () => {
    const screen = documentPaginationScreen(setup());
    const first = await screen.respond(0, [newsletter(1)], 3);
    assert.equal(screen.calls[1]?.args[0].page, 1);
    const previousSignal = screen.calls[1].args[1];
    if (condition === 'search') {
      elements(first, 'TextInput')[0].props.onChangeText(' Notice ');
      screen.runner.render();
      assert.equal(screen.calls.length, 2);
      screen.settleSearch('Notice');
    } else {
      elements(first, 'ChildFilterBar')[0].props.onSelect('Child');
      screen.runner.render();
    }
    const expectedParams = {
      childName: condition === 'child' ? 'Child' : undefined,
      search: condition === 'search' ? 'Notice' : undefined,
    };
    assert.equal(previousSignal.aborted, true);
    assert.deepEqual({ ...screen.calls[2].args[0] }, { ...expectedParams, page: 0 });

    const pending = await screen.respond(1, [newsletter(2, 'Old result', 'COMPLETED')], 3);
    assert.equal(elements(pending, 'DocumentCard').length, 0);
    await screen.respond(2, [newsletter(3)], 2);
    assert.deepEqual({ ...screen.calls[3].args[0] }, { ...expectedParams, page: 1 });
    const visible = await screen.respond(3, [newsletter(4, 'Current result', 'COMPLETED')], 2);
    assert.equal(elements(visible, 'DocumentCard')[0].props.item.title, 'Current result');
    screen.runner.unmount();
  });
});

test('an offline initial translation waits and resumes on reconnect without showing failure', async () => {
  const r = setup();
  const api = queuedApi();
  onlineManager.setOnline(false);
  r.client.mount();
  const view = r.observe(
    r.load('src/query/options.ts').serverOptions(r.scope(), 'translation', [1], api.request)
  );
  const runner = hookHarness('src/components/scan/result/FullDocTab.tsx', {
    ...ui(r, '../../../'),
    '../../../api/newsletter': { NewsletterApiError: Error },
    '../../../query/hooks': { useServerQuery: () => view.result },
    '../../../types/language': { fromServerLanguageCode: () => 'en' },
    '../../common/CenteredMessage': { default: 'CenteredMessage' },
    '../../common/QueryNotice': { default: 'QueryNotice' },
    './FullDocPageSection': {},
    './PageImageViewerModal': {},
    './TextSection': { default: 'TextSection' },
  });
  runner.render({ newsletterId: 1 });
  assert.equal(view.result.isLoading, false);
  assert.equal(api.calls.length, 0);
  assert.equal(elements(runner.result, 'QueryNotice')[0].props.message, 'common.waitingConnection');
  onlineManager.setOnline(true);
  await r.flush();
  assert.equal(api.calls.length, 1);
  api.calls[0].resolve({ originalText: 'Original', translatedText: 'Translated', language: 'EN' });
  await r.flush();
  runner.render();
  assert.equal(elements(runner.result, 'QueryNotice').length, 0);
  assert.equal(elements(runner.result, 'TextSection').length, 2);
  runner.unmount();
});

const scanSelect = (r, query) => {
  const routes = [];
  const runner = hookHarness('app/scan/index.tsx', {
    ...ui(r),
    'expo-router': { router: { push: (route) => routes.push(route) } },
    'expo-document-picker': {},
    '../../src/components/common/SelectionCard': { default: 'SelectionCard' },
    '../../src/components/scan/ScanHelpModal': {},
    '../../src/components/scan/ScanStepIndicator': {},
    '../../src/constants/scan': {},
    '../../src/query/resources': { useChildrenQuery: () => query },
    '../../src/utils/scanImage': {},
  });
  runner.render();
  return {
    runner,
    routes,
    camera: () => elements(runner.result, 'PrimaryButton')[0].props,
  };
};
const child = (id, name = `Child ${id}`) => ({ id, name, grade: 1, colorCode: '#fff' });

test('scan distinguishes a failed child lookup from a successfully empty child list', () => {
  const r = setup();
  let retries = 0;
  const query = {
    error: transient(),
    refetch: () => {
      retries += 1;
    },
  };
  const screen = scanSelect(r, query);
  assert.equal(screen.camera().disabled, true);
  screen.camera().onPress();
  assert.equal(screen.routes.length, 0);
  elements(screen.runner.result, 'QueryNotice')[0].props.onRetry();
  assert.equal(retries, 1);
  query.error = null;
  query.data = [];
  screen.runner.render();
  assert.equal(screen.camera().disabled, false);
  screen.camera().onPress();
  assert.equal(screen.routes[0].params.childId, '');
  screen.runner.unmount();
});

test('scan keeps an explicit unassigned selection after child metadata is refreshed', () => {
  const r = setup();
  const query = { data: [child(1)] };
  const screen = scanSelect(r, query);
  screen.camera().onPress();
  assert.equal(screen.routes[0].params.childId, '1');
  elements(screen.runner.result, 'TouchableOpacity')
    .find((node) => node.props.accessibilityLabel === 'scan.select.unknown')
    .props.onPress();
  query.data = [child(1, 'Renamed')];
  screen.runner.render();
  screen.camera().onPress();
  assert.equal(screen.routes[1].params.childId, '');
  screen.runner.unmount();
});

test('scan replaces a selected child that was deleted with a remaining child', () => {
  const r = setup();
  const query = { data: [child(1), child(2)] };
  const screen = scanSelect(r, query);
  elements(screen.runner.result, 'SelectionCard')[1].props.onPress();
  screen.runner.render();
  screen.camera().onPress();
  assert.equal(screen.routes[0].params.childId, '2');
  query.data = [child(1)];
  screen.runner.render();
  screen.camera().onPress();
  assert.equal(screen.routes[1].params.childId, '1');
  screen.runner.unmount();
});

test('profile lookup failure offers retry before presenting account connection controls', () => {
  const r = setup();
  let retries = 0;
  const query = {
    error: transient(),
    refetch: () => {
      retries += 1;
    },
  };
  const runner = hookHarness('app/profile/edit.tsx', {
    ...ui(r),
    '@react-native-google-signin/google-signin': {},
    'expo-router': { useLocalSearchParams: () => ({}) },
    'expo-web-browser': {},
    '../../assets/social/google.png': {},
    '../../assets/social/kakao.png': {},
    '../../assets/icon.png': {},
    '../../src/api/auth': {},
    '../../src/auth/session': {},
    '../../src/api/user': {},
    '../../src/components/auth/FormField': {},
    '../../src/components/common/ConfirmModal': {},
    '../../src/constants/socialAuth': {},
    '../../src/query/hooks': { useApiMutation: (fn) => fn },
    '../../src/query/resources': { useProfileQuery: () => query },
    '../../src/store/kakaoAuthStore': {},
    '../../src/styles/profile/accountLink': { default: {} },
    '../../src/styles/profile/profileEdit': { default: {} },
    '../../src/utils/authSession': r.session,
    '../../src/utils/pendingLink': {},
    '../../src/validation/auth': {},
  });
  runner.render();
  assert.equal(elements(runner.result, 'TouchableOpacity').length, 0);
  elements(runner.result, 'QueryNotice')[0].props.onRetry();
  assert.equal(retries, 1);
  query.error = null;
  query.data = {
    loginId: 'parent',
    name: 'Name',
    passwordLoginAvailable: true,
    googleLinked: true,
  };
  runner.render();
  assert.ok(elements(runner.result, 'TouchableOpacity').length > 0);
  assert.equal(elements(runner.result, 'QueryNotice').length, 0);
  runner.unmount();
});

const page = (ids, nextCursor = null) => ({
  notifications: ids.map((id) => ({
    id,
    read: false,
    type: 'SYSTEM',
    title: 'Notice',
    body: 'Body',
    payload: {},
    createdAt: '2026-11-22T00:00:00',
  })),
  hasNext: nextCursor !== null,
  nextCursor,
});
const notificationHook = (r) => {
  const childApi = queuedApi();
  const children = r.observe(
    r.load('src/query/options.ts').serverOptions(r.scope(), 'children', [], childApi.request)
  );
  const list = r.observe(
    r.load('src/query/notifications.ts').notificationListOptions(r.scope()),
    true
  );
  const runner = hookHarness('src/hooks/notifications/useNotificationList.ts', {
    '@react-navigation/native': { useIsFocused: () => true },
    '@tanstack/react-query': { useInfiniteQuery: () => list.result },
    '../../query/client': r.load('src/query/client.ts'),
    '../../query/hooks': {
      useSessionScope: () => ({ ...r.scope(), authenticated: true }),
      useApiMutation: (fn) => fn,
    },
    '../../query/notifications': r.load('src/query/notifications.ts'),
    '../../query/resources': { useChildrenQuery: () => children.result, useUnreadQuery: () => {} },
    '../../query/state': r.load('src/query/state.ts'),
  });
  runner.render();
  return { runner, childApi, children, list };
};

test('notification retry refetches a failed child query as well as notifications', async () => {
  const r = setup();
  const screen = notificationHook(r);
  await r.flush();
  r.calls.pages.calls[0].resolve(page([1]));
  screen.childApi.calls[0].reject(transient());
  await r.flush();
  screen.runner.render();
  assert.equal(screen.runner.result.loadError, true);
  screen.runner.result.loadInitial();
  await r.flush();
  assert.equal(screen.childApi.calls.length, 2);
  assert.equal(r.calls.pages.calls.length, 2);
  screen.childApi.calls[1].resolve([]);
  r.calls.pages.calls[1].resolve(page([1]));
  await r.flush();
  screen.runner.render();
  assert.equal(screen.runner.result.loadError, false);
  screen.runner.unmount();
});

test('notification pagination failure keeps the list and retries the failed cursor', async () => {
  const r = setup();
  const hook = notificationHook(r);
  await r.flush();
  hook.childApi.calls[0].resolve([]);
  r.calls.pages.calls[0].resolve(page([1], 2));
  await r.flush();
  hook.runner.render();
  const more = hook.runner.result.loadMore();
  await r.flush();
  r.calls.pages.calls[1].reject(transient());
  await more;
  hook.runner.render();
  assert.equal(hook.runner.result.loadError, false);
  assert.equal(hook.runner.result.refreshError, true);
  assert.equal(hook.runner.result.notifications.length, 1);
  const screen = hookHarness('app/notifications/index.tsx', {
    ...ui(r),
    'expo-router': {},
    '../../src/components/common/HeaderMenuButton': {},
    '../../src/components/common/ChildFilterBar': {},
    '../../src/styles/notifications/notifications': { default: {} },
    '../../src/hooks/notifications/useNotificationList': { default: () => hook.runner.result },
    '../../src/utils/date': { fmt: () => '2026-11-22' },
  });
  screen.render();
  const list = elements(screen.result, 'FlatList')[0];
  assert.equal(list.props.data.length, 2);
  elements(list.props.ListFooterComponent, 'QueryNotice')[0].props.onRetry();
  await r.flush();
  assert.equal(r.calls.pages.calls[2].args[0].cursor, 2);
  r.calls.pages.calls[2].resolve(page([]));
  await r.flush();
  hook.runner.render();
  assert.equal(hook.runner.result.refreshError, false);
  screen.unmount();
  hook.runner.unmount();
});
