/* eslint-env node */
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { test } = require('node:test');
const { createFixture } = require('../scripts/e2e/fixture-server.cjs');

const withApi = async (scenario, exercise) => {
  const loginId = 'fixture-parent';
  const password = 'fixture-password';
  const { handle, verify } = createFixture({ scenario, loginId, password });
  const request = async (route, { method = 'GET', body, token } = {}) => {
    const incoming = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
      method,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    const [status, result, onSent] = await handle(
      incoming,
      new URL(`http://localhost/api/v1${route}`)
    );
    onSent?.();
    return new Response(JSON.stringify(result), { status });
  };
  assert.equal((await request('/newsletters')).status, 401);
  const login = await request('/auth/login', { method: 'POST', body: { loginId, password } });
  assert.equal(login.status, 200);
  const { result: session } = await login.json();
  await exercise(
    (route, options) => request(route, { ...options, token: session.accessToken }),
    session,
    verify
  );
};

test('Maestro fixtures revoke authentication at logout', async () => {
  await withApi('auth', async (request, { refreshToken }, verify) => {
    const response = await request('/auth/logout', { method: 'POST', body: { refreshToken } });
    assert.equal(response.status, 200);
    assert.equal((await request('/users/me')).status, 401);
    await verify();
  });
});

test('Maestro document retry exhausts the automatic retries before recovery', async () => {
  await withApi('document-retry', async (request, _session, verify) => {
    const first = await request('/newsletters?page=0');
    const second = await request('/newsletters?page=0');
    const third = await request('/newsletters?page=0');
    assert.deepEqual([first.status, second.status, third.status], [503, 503, 503]);
    const retry = await request('/newsletters?page=0');
    const { result } = await retry.json();
    assert.equal(retry.status, 200);
    assert.equal(result.newsletters[0].newsletterId, 101);
    await verify();
  });
});

test('Maestro checklist writes persist only within the current fixture server', async () => {
  const getChecklist = async (request) => {
    const response = await request('/newsletters/101/checklist?type=CHECKLIST');
    const { result } = await response.json();
    return result.items[0].isCompleted;
  };
  await withApi('checklist', async (request, _session, verify) => {
    assert.equal(await getChecklist(request), false);
    const change = await request('/checklists/301/complete', {
      method: 'PATCH',
      body: { isCompleted: true },
    });
    assert.equal(change.status, 200);
    const verification = verify();
    assert.equal(await getChecklist(request), true);
    await verification;
  });
  await withApi('checklist', async (request) => assert.equal(await getChecklist(request), false));
});

test('Maestro checklist verification times out if the updated state is never read', async () => {
  await withApi('checklist', async (request, _session, verify) => {
    await request('/newsletters/101/checklist');
    const change = await request('/checklists/301/complete', {
      method: 'PATCH',
      body: { isCompleted: true },
    });
    assert.equal(change.status, 200);
    await assert.rejects(verify({ timeoutMs: 0 }), /waiting for a completed checklist response/);
  });
});

test('Maestro calendar fixture preserves PATCH and accepts the retried POST', async () => {
  await withApi('calendar-register', async (request, _session, verify) => {
    const calendar = '/newsletters/102/calendar';
    const correctedDate = '2030-05-18';
    const tempEventId = 'field-trip';
    const post = () =>
      request(calendar, {
        method: 'POST',
        body: {
          events: [{ tempEventId, title: 'E2E Field Trip', startAt: correctedDate, endAt: null }],
        },
      });
    assert.equal((await post()).status, 400);
    const patch = await request(`${calendar}/dates`, {
      method: 'PATCH',
      body: { events: [{ tempEventId, correctedDate }] },
    });
    assert.equal(patch.status, 200);
    assert.equal((await post()).status, 503);
    const preview = await request(`${calendar}/preview`);
    assert.equal((await preview.json()).result.events[0].startAt, correctedDate);
    assert.equal((await post()).status, 200);
    await verify();
  });
});
