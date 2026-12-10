/* eslint-env node */
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createServer } = require('node:http');
const { Readable } = require('node:stream');
const { setTimeout: delay } = require('node:timers/promises');
const { isDeepStrictEqual } = require('node:util');

const createdAt = '2026-05-01T09:00:00Z';
const child = {
  id: 11,
  name: 'E2E Child',
  schoolName: 'E2E School',
  schoolCode: '1000001',
  officeCode: 'B10',
  roadAddress: 'E2E Street',
  grade: 2,
  className: '1',
  colorCode: '#2BAEE0',
  createdAt,
};
const documents = [
  { newsletterId: 101, title: 'E2E Field Trip Notice', isCalendarRegistered: true },
  { newsletterId: 102, title: 'E2E Calendar Draft', isCalendarRegistered: false },
];
const checklist = {
  checklistId: 301,
  type: 'CHECKLIST',
  content: 'Pack the permission slip',
  detail: null,
  targetDate: null,
  targetDateLabel: null,
};
const event = {
  tempEventId: 'field-trip',
  title: 'E2E Field Trip',
  extractedDate: '2030-05-17',
  isDateExtracted: true,
  endAt: null,
  allDay: true,
};
const editedDate = '2030-05-18';
const summary = { title: 'Trip summary', summary: 'Return the signed slip by Friday.' };
const translation = { originalText: 'Synthetic school notice.', language: 'KO', fileUrl: '' };

const ok = (result) => [200, { result }];
const error = (status, code) => [status, { code, message: code }];
const unavailable = () => error(503, 'E2E_UNAVAILABLE');
const invalid = () => error(400, 'E2E_UNEXPECTED_INPUT');

const readBody = (request) => new Response(Readable.toWeb(request)).json();

const createFixture = ({ scenario, loginId, password }) => {
  const { promise: checklistReadAfterWrite, resolve: recordChecklistRead } =
    Promise.withResolvers();
  const state = {
    session: null,
    loggedOut: false,
    listErrors: 0,
    listSuccesses: 0,
    detailRead: false,
    summaryRead: false,
    checklistCompleted: false,
    correctedDate: event.extractedDate,
    dateWrites: 0,
    calendarPosts: 0,
    calendarRegistered: false,
  };
  const documentInfo = (document) => ({
    ...document,
    isCalendarRegistered: document.isCalendarRegistered || state.calendarRegistered,
    childName: child.name,
    childGrade: child.grade,
    childColor: child.colorCode,
    createdAt,
    status: 'COMPLETED',
  });

  const handle = async (request, url) => {
    const route = `${request.method} ${url.pathname}`;
    if (route === 'POST /api/v1/auth/login') {
      const body = await readBody(request);
      if (body.loginId !== loginId || body.password !== password) return error(401, 'AUTH4011');
      state.session = { accessToken: randomUUID(), refreshToken: randomUUID() };
      return ok({
        ...state.session,
        tokenType: 'Bearer',
        accessTokenExpiresAt: '2099-01-01T00:00:00Z',
        refreshTokenExpiresAt: '2099-01-01T00:00:00Z',
        rememberMe: body.rememberMe,
      });
    }
    if (route === 'GET /api/v1/schools/classes') {
      return ok({
        classes: [{ academicYear: '2026', grade: child.grade, className: child.className }],
      });
    }
    if (!state.session || request.headers.authorization !== `Bearer ${state.session.accessToken}`) {
      return error(401, 'E2E_UNAUTHORIZED');
    }

    switch (route) {
      case 'POST /api/v1/auth/logout': {
        const body = await readBody(request);
        if (body.refreshToken !== state.session.refreshToken) return invalid();
        state.session = null;
        state.loggedOut = true;
        return ok(null);
      }
      case 'GET /api/v1/users/me':
        return ok({
          userId: 1,
          loginId,
          email: 'parent@example.test',
          name: 'E2E Parent',
          languageCode: 'KO',
          phoneNumber: '',
          notificationEnabled: false,
          notificationPreference: 'OFF',
          createdAt,
          kakaoLinked: false,
          googleLinked: false,
          passwordLoginAvailable: true,
        });
      case 'GET /api/v1/children':
        return ok([child]);
      case 'GET /api/v1/calendars/school-meals':
        return ok({ schoolMeals: [] });
      case 'GET /api/v1/calendars/elementary-timetables':
        return ok({ schoolTimetables: [] });
      case 'GET /api/v1/checklists/today':
        return ok({ checklists: [] });
      case 'GET /api/v1/notifications/unread-count':
        return ok({ unreadCount: 0 });
      case 'GET /api/v1/newsletters/recent':
        return ok({ groups: [] });
      case 'GET /api/v1/newsletters':
        // The app retries transient reads twice before showing the manual retry button.
        if (scenario === 'document-retry' && state.listErrors < 3) {
          state.listErrors += 1;
          return unavailable();
        }
        state.listSuccesses += 1;
        return ok({
          newsletters:
            Number(url.searchParams.get('page')) === 0 ? documents.map(documentInfo) : [],
          totalCount: documents.length,
        });
      case 'GET /api/v1/newsletters/101':
      case 'GET /api/v1/newsletters/102': {
        const document = documents.find(({ newsletterId }) =>
          url.pathname.endsWith(`/${newsletterId}`)
        );
        state.detailRead = true;
        return ok({
          ...documentInfo(document),
          ...translation,
          summary: summary.summary,
          translatedText: null,
        });
      }
      case 'GET /api/v1/newsletters/101/translation':
      case 'GET /api/v1/newsletters/102/translation':
        return ok(translation);
      case 'GET /api/v1/newsletters/101/summary':
        state.summaryRead = true;
        return ok(summary);
      case 'GET /api/v1/newsletters/101/conversation-topics':
        return ok({ topics: [] });
      case 'GET /api/v1/newsletters/101/cultural-guides':
        return ok({ guides: [] });
      case 'GET /api/v1/newsletters/101/checklist': {
        const isCompleted = state.checklistCompleted;
        const onSent = isCompleted ? () => recordChecklistRead(true) : undefined;
        return [...ok({ items: [{ ...checklist, isCompleted }] }), onSent];
      }
      case 'PATCH /api/v1/checklists/301/complete': {
        const body = await readBody(request);
        if (typeof body.isCompleted !== 'boolean') return invalid();
        state.checklistCompleted = body.isCompleted;
        return ok(null);
      }
      case 'GET /api/v1/newsletters/102/calendar/preview':
        return ok({
          events: [{ ...event, extractedDate: state.correctedDate, startAt: state.correctedDate }],
        });
      case 'PATCH /api/v1/newsletters/102/calendar/dates': {
        const body = await readBody(request);
        if (
          !isDeepStrictEqual(body.events, [
            { tempEventId: event.tempEventId, correctedDate: editedDate },
          ])
        ) {
          return invalid();
        }
        state.dateWrites += 1;
        state.correctedDate = editedDate;
        return ok(null);
      }
      case 'POST /api/v1/newsletters/102/calendar': {
        const body = await readBody(request);
        const expected = [
          { tempEventId: event.tempEventId, title: event.title, startAt: editedDate, endAt: null },
        ];
        if (state.correctedDate !== editedDate || !isDeepStrictEqual(body.events, expected)) {
          return invalid();
        }
        state.calendarPosts += 1;
        if (scenario === 'calendar-register' && state.calendarPosts === 1) return unavailable();
        state.calendarRegistered = true;
        return ok({ registeredCount: 1 });
      }
      default:
        return error(404, 'E2E_ROUTE_NOT_FOUND');
    }
  };

  const verify = async ({ signal, timeoutMs = 15_000 } = {}) => {
    signal?.throwIfAborted();
    switch (scenario) {
      case 'auth':
        assert.equal(state.loggedOut, true, 'The server must receive logout');
        break;
      case 'document-summary':
        assert.ok(state.listSuccesses && state.detailRead && state.summaryRead);
        break;
      case 'checklist': {
        const timer = new AbortController();
        const waitSignal = signal ? AbortSignal.any([signal, timer.signal]) : timer.signal;
        try {
          const read = await Promise.race([
            checklistReadAfterWrite,
            delay(timeoutMs, false, { signal: waitSignal }),
          ]);
          assert.ok(read, 'Timed out waiting for a completed checklist response after the PATCH');
          assert.equal(state.checklistCompleted, true, 'The checklist item must remain completed');
        } finally {
          timer.abort();
        }
        break;
      }
      case 'calendar-register':
        assert.equal(state.dateWrites, 1, 'A successful date edit must be sent once');
        assert.equal(state.calendarPosts, 2, 'Register must fail once and succeed on retry');
        assert.equal(state.calendarRegistered, true);
        break;
      case 'document-retry':
        assert.equal(state.listErrors, 3);
        assert.ok(state.listSuccesses);
        break;
      default:
        throw new Error(`Unknown fixture scenario: ${scenario}`);
    }
  };

  return { handle, verify };
};

const createFixtureServer = ({ report = () => {}, ...options }) => {
  const { handle, verify } = createFixture(options);
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const [status, body, onSent] = await handle(request, url).catch(() => invalid());
    report(`${request.method} ${url.pathname} ${status}`);
    response
      .writeHead(status, { 'Content-Type': 'application/json' })
      .end(JSON.stringify(body), onSent);
  });
  return { server, verify };
};

module.exports = { createFixture, createFixtureServer };
