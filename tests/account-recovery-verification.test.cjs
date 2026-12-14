/* eslint-env node */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { hookHarness, queuedApi } = require('./helpers/hookHarness.cjs');

class AuthApiError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

const elements = (tree, type) => {
  if (Array.isArray(tree)) return tree.flatMap((child) => elements(child, type));
  if (!tree || typeof tree !== 'object') return [];
  return [...(tree.type === type ? [tree.props] : []), ...elements(tree.props?.children, type)];
};

const setup = (mode) => {
  const api = {
    findId: { send: queuedApi(), verify: queuedApi() },
    findPassword: { send: queuedApi(), verify: queuedApi() },
  };
  const { send, verify } = api[mode];
  const navigations = [];
  const findId = mode === 'findId';
  const session = { version: 0 };
  const jsx = (type, props) => ({ type, props });
  const authApi = {
    AuthApiError,
    sendFindLoginIdCode: api.findId.send.request,
    sendFindPasswordCode: api.findPassword.send.request,
    findLoginId: api.findId.verify.request,
    verifyPasswordResetCode: api.findPassword.verify.request,
  };
  let now = 100000;
  const runner = hookHarness(
    findId ? 'app/(auth)/find-id.tsx' : 'app/(auth)/find-password.tsx',
    {
      'expo-router': { router: { push: (target) => navigations.push(target) } },
      'react/jsx-runtime': { jsx, jsxs: jsx },
      'react-i18next': { useTranslation: () => ({ t: (key) => key, i18n: { language: 'ko' } }) },
      'react-native': {
        View: 'View',
        Text: 'Text',
        TouchableOpacity: 'TouchableOpacity',
        ScrollView: 'ScrollView',
        StyleSheet: { create: (styles) => styles },
      },
      '@expo/vector-icons': { Ionicons: 'Ionicons' },
      '@react-navigation/native': {},
      '@tanstack/react-query': { useMutation: ({ mutationFn }) => ({ mutateAsync: mutationFn }) },
      '../utils/authSession': {
        assertCurrentSession: () => {},
        getSessionSnapshot: () => session,
        subscribeSession: () => () => {},
      },
      './client': {},
      './options': {},
      '../../api/auth': authApi,
      '../../src/components/auth/FormField': { default: 'FormField' },
      '../../src/components/common/Button': { PrimaryButton: 'PrimaryButton' },
      '../../src/constants/colors': { default: { text: {}, gray: {}, primary: {} } },
      '../../src/constants/fonts': { default: {} },
      '../../src/constants/layout': { default: {} },
    },
    { Date: { now: () => now } },
    'default',
    ['src/hooks/auth/useAccountRecoveryVerification.ts', 'src/query/hooks.ts']
  );
  const key = (name) => `auth.${mode}.${name}`;
  const field = (name) =>
    elements(runner.result, 'FormField').find((input) => input.label === key(name));
  const submit = () =>
    elements(runner.result, 'PrimaryButton').find((button) => button.label === key('submit'));
  const change = (name, value) => {
    field(name).onChangeText(value);
    runner.render();
  };
  const press = (name) => {
    const button = field(name).rightButton;
    assert.equal(button.disabled, false);
    const pending = button.onPress();
    runner.render();
    return pending;
  };
  const sendCode = async (seconds = 30) => {
    const pending = press('email');
    send.calls.at(-1).resolve({ codeTtlSeconds: seconds, resendCooldownSeconds: 5 });
    await pending;
    await runner.flush();
  };
  const advance = (seconds) => {
    now += seconds * 1000;
    runner.runTimers();
  };

  runner.render();
  if (!findId) change('id', 'first-id');
  change('email', ' First@Example.com ');
  return {
    runner,
    send,
    verify,
    navigations,
    field,
    submit,
    change,
    press,
    sendCode,
    advance,
    key,
  };
};

['findId', 'findPassword'].forEach((mode) => {
  const accountField = mode === 'findId' ? 'email' : 'id';
  const newInput = mode === 'findId' ? 'second@example.com' : 'second-id';

  test(`${mode}: a successful send for the previous account cannot start a countdown`, async () => {
    const { runner, send, field, change, press, key } = setup(mode);
    const pending = press('email');
    change(accountField, newInput);
    send.calls[0].resolve({ codeTtlSeconds: 90 });
    await pending;
    await runner.flush();
    assert.equal(field('email').validationMessage, undefined);
    assert.equal(field('email').rightButton.label, key('send'));
    assert.equal(field('email').rightButton.disabled, false);
    assert.equal(field('code'), undefined);
  });

  test(`${mode}: an earlier send cannot change messages or the timer after an input edit`, async () => {
    const { runner, send, field, change, press, key } = setup(mode);
    const original = field(accountField).value;
    const oldSend = press('email');
    change(accountField, newInput);
    assert.equal(field('email').rightButton.label, key('send'));
    assert.equal(field('email').validationMessage, undefined);
    change(accountField, original);
    const newSend = press('email');
    assert.equal(send.calls.length, 2);
    send.calls[0].resolve({ codeTtlSeconds: 90 });
    await oldSend;
    await runner.flush();
    assert.equal(field('email').rightButton.label, key('sending'));
    assert.equal(field('email').validationMessage, undefined);
    assert.equal(field('code'), undefined);
    send.calls[1].resolve({ codeTtlSeconds: 30 });
    await newSend;
    await runner.flush();
    assert.equal(field('email').rightButton.label, '00:30');
    assert.equal(field('email').validationState, 'success');
  });

  test(`${mode}: a delayed verification cannot confirm a changed account`, async () => {
    const { runner, verify, field, submit, change, press, sendCode, key } = setup(mode);
    await sendCode();
    change('code', '123456');
    const oldVerify = press('code');
    change(accountField, newInput);
    assert.equal(field('code'), undefined);
    await sendCode();
    change('code', '234567');
    const newVerify = press('code');
    verify.calls[0].resolve({ loginId: 'old-id' });
    await oldVerify;
    await runner.flush();
    assert.equal(field('email').rightButton.label, '00:30');
    assert.equal(field('code').rightButton.label, key('verifying'));
    assert.equal(field('code').validationMessage, undefined);
    assert.equal(submit().disabled, true);
    verify.calls[1].reject(new AuthApiError('AUTH4221'));
    await newVerify;
    await runner.flush();
    assert.equal(field('code').validationMessage, 'auth.register.basic.error.codeWrong');
  });

  test(`${mode}: only the current email can display a send error`, async () => {
    const { runner, send, field, change, press, key } = setup(mode);
    const first = press('email');
    change('email', 'second@example.com');
    send.calls[0].reject(new AuthApiError('AUTH4041'));
    await first;
    await runner.flush();
    assert.equal(field('email').validationMessage, undefined);
    assert.equal(field('email').rightButton.label, key('send'));
    assert.equal(
      elements(runner.result, 'Text').some(({ children }) => children === key('error.generic')),
      false
    );

    const second = press('email');
    send.calls[1].reject(new AuthApiError('AUTH4041'));
    await second;
    await runner.flush();
    if (mode === 'findId') {
      assert.equal(field('email').validationMessage, key('error.emailNotFound'));
    } else {
      assert.ok(
        elements(runner.result, 'Text').some(({ children }) => children === key('error.generic'))
      );
    }
    assert.equal(field('email').rightButton.disabled, false);
  });

  test(`${mode}: blur drops a pending send and allows the same input to retry`, async () => {
    const { runner, send, field, press, key } = setup(mode);
    const oldSend = press('email');
    runner.blur();
    send.calls[0].resolve({ codeTtlSeconds: 90 });
    await oldSend;
    await runner.flush();
    assert.equal(field('email').validationMessage, undefined);
    assert.equal(field('code'), undefined);
    runner.focus();
    assert.equal(field('email').rightButton.label, key('send'));
    const newSend = press('email');
    runner.unmount();
    send.calls[1].resolve({ codeTtlSeconds: 60 });
    await newSend;
    assert.equal(runner.postUnmountUpdates, 0);
  });

  test(`${mode}: blur stops the timer and a late verification error leaves retry available`, async () => {
    const { runner, verify, field, submit, change, press, sendCode, advance, key } = setup(mode);
    await sendCode();
    change('code', '123456');
    const oldVerify = press('code');
    runner.blur();
    advance(5);
    assert.equal(field('email').rightButton.label, '00:30');
    runner.focus();
    assert.equal(field('email').rightButton.label, '00:25');
    assert.equal(field('code').rightButton.disabled, true);
    assert.equal(field('code').rightButton.label, key('verifying'));
    const duplicate = field('code').rightButton.onPress();
    assert.equal(verify.calls.length, 1);
    await duplicate;
    verify.calls[0].reject(new AuthApiError('AUTH4221'));
    await oldVerify;
    await runner.flush();
    assert.equal(field('code').validationMessage, undefined);
    assert.equal(field('code').rightButton.label, key('confirm'));
    assert.equal(submit().disabled, true);
    const newVerify = press('code');
    assert.equal(verify.calls.length, 2);
    runner.unmount();
    verify.calls[1].resolve({ loginId: 'late-id' });
    await newVerify;
    advance(25);
    assert.equal(runner.postUnmountUpdates, 0);
  });

  test(`${mode}: a pending verification blocks resend after returning to an expired code`, async () => {
    const { runner, send, verify, field, submit, change, press, sendCode, advance } = setup(mode);
    await sendCode();
    change('code', '123456');
    const pending = press('code');
    runner.blur();
    advance(30);
    runner.focus();
    assert.equal(field('email').rightButton.disabled, true);
    const resend = field('email').rightButton.onPress();
    assert.equal(send.calls.length, 1);
    await resend;

    verify.calls[0].resolve({ loginId: 'old-id' });
    await pending;
    await runner.flush();
    assert.equal(field('code').validationMessage, 'auth.register.basic.error.codeExpired');
    assert.equal(submit().disabled, true);
    await sendCode();
    assert.equal(send.calls.length, 2);
  });

  test(`${mode}: verification that settles out of focus leaves no resend lock on return`, async () => {
    const { runner, send, verify, field, submit, change, press, sendCode, advance } = setup(mode);
    await sendCode();
    change('code', '123456');
    const pending = press('code');
    runner.blur();
    verify.calls[0].resolve({ loginId: 'old-id' });
    await pending;
    await runner.flush();
    assert.equal(submit().disabled, true);
    advance(30);
    runner.focus();
    assert.equal(field('code').validationMessage, 'auth.register.basic.error.codeExpired');
    await sendCode();
    assert.equal(send.calls.length, 2);
  });

  test(`${mode}: editing a pending code keeps confirmation and resend locked until it settles`, async () => {
    const { runner, send, verify, field, submit, change, press, sendCode, advance } = setup(mode);
    await sendCode();
    change('code', '123456');
    const pending = press('code');
    change('code', '234567');
    assert.equal(field('code').value, '234567');
    assert.equal(field('code').rightButton.disabled, true);
    const confirm = field('code').rightButton.onPress();
    assert.equal(verify.calls.length, 1);
    await confirm;

    advance(30);
    assert.equal(field('email').rightButton.disabled, true);
    const resend = field('email').rightButton.onPress();
    assert.equal(send.calls.length, 1);
    await resend;

    verify.calls[0].resolve({ loginId: 'old-id' });
    await pending;
    await runner.flush();
    assert.equal(submit().disabled, true);
    await sendCode();
    assert.equal(send.calls.length, 2);
  });

  test(`${mode}: returning to earlier account input keeps its verification lock`, async () => {
    const { runner, send, verify, field, change, press, sendCode } = setup(mode);
    await sendCode();
    change('code', '123456');
    const pending = press('code');
    const original = field(accountField).value;
    change(accountField, newInput);
    assert.equal(field('email').rightButton.disabled, false);
    change(accountField, original);
    assert.equal(field('email').rightButton.disabled, true);

    verify.calls[0].reject(new AuthApiError('AUTH4221'));
    await pending;
    await runner.flush();
    assert.equal(field('code'), undefined);
    await sendCode();
    assert.equal(send.calls.length, 2);
  });

  test(`${mode}: expiry allows resend and current verification completes the flow`, async () => {
    const { runner, send, verify, navigations, field, submit, change, press, sendCode, advance } =
      setup(mode);
    await sendCode();
    change('code', '123');
    await press('code');
    assert.equal(verify.calls.length, 0);
    assert.equal(field('code').validationMessage, 'auth.register.basic.error.codeFormat');
    advance(31);
    assert.equal(field('code').validationMessage, 'auth.register.basic.error.codeExpired');
    assert.equal(field('code').rightButton.disabled, true);
    await sendCode();
    assert.equal(send.calls.length, 2);
    assert.equal(field('code').value, '');
    change('code', '123456');
    const pending = press('code');
    verify.calls[0].resolve({ loginId: 'found-id' });
    await pending;
    await runner.flush();
    assert.equal(field('code').validationMessage, 'auth.register.basic.error.emailVerified');
    assert.equal(field('code').editable, false);
    assert.equal(submit().disabled, false);
    submit().onPress();
    runner.render();
    if (mode === 'findId') {
      assert.ok(elements(runner.result, 'Text').some(({ children }) => children === 'found-id'));
    } else {
      assert.equal(navigations[0].pathname, '/(auth)/reset-password');
      assert.equal(navigations[0].params.loginId, 'first-id');
      assert.equal(navigations[0].params.email, 'first@example.com');
    }
  });

  test(`${mode}: expiry waits for an in-flight verification before allowing resend`, async () => {
    const { runner, send, verify, field, submit, change, press, sendCode, advance, key } =
      setup(mode);
    await sendCode();
    change('code', '123456');
    const verifyPending = press('code');
    const resend = field('email').rightButton.onPress;
    advance(30);
    assert.equal(field('email').rightButton.disabled, true);
    assert.equal(field('code').rightButton.label, key('verifying'));
    assert.equal(field('code').validationMessage, undefined);
    const resendPending = resend();
    assert.equal(send.calls.length, 1);
    await resendPending;

    verify.calls[0].reject(new AuthApiError('AUTH4221'));
    await verifyPending;
    await runner.flush();
    assert.equal(field('code').validationMessage, 'auth.register.basic.error.codeExpired');
    assert.equal(submit().disabled, true);
    await sendCode();
    assert.equal(send.calls.length, 2);
  });

  test(`${mode}: blank account fields cannot dispatch a send`, async () => {
    const { field, change, send } = setup(mode);
    const sendFromPreviousRender = field('email').rightButton.onPress;
    change(accountField, '   ');
    assert.equal(field('email').rightButton.disabled, true);
    const pending = sendFromPreviousRender();
    assert.equal(send.calls.length, 0);
    await pending;
  });
});

test('editing the code invalidates its pending verification while keeping the current email timer', async () => {
  const { runner, verify, field, submit, change, press, sendCode, advance } = setup('findId');
  await sendCode();
  change('code', '123456');
  const first = press('code');
  change('code', '234567');
  verify.calls[0].resolve({ loginId: 'old-id' });
  await first;
  await runner.flush();
  assert.equal(field('code').validationMessage, undefined);
  assert.equal(submit().disabled, true);
  assert.equal(field('email').rightButton.label, '00:30');

  const second = press('code');
  advance(30);
  verify.calls[1].resolve({ loginId: 'current-id' });
  await second;
  await runner.flush();
  assert.equal(field('code').validationMessage, 'auth.register.basic.error.emailVerified');
  assert.equal(submit().disabled, false);
});
