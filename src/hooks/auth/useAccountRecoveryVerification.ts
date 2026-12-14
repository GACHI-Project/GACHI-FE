import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  AuthApiError,
  findLoginId,
  sendFindLoginIdCode,
  sendFindPasswordCode,
  verifyPasswordResetCode,
} from '../../api/auth';
import { useApiMutation } from '../../query/hooks';

type RecoveryMode = 'findId' | 'findPassword';
type Account = { email: string; loginId: string };

type Verification =
  | { status: 'idle' }
  | { status: 'sending'; requestId: number }
  | { status: 'sendFailed'; messageKey: string }
  | { status: 'sent'; expiresAt: number; errorKey?: string }
  | { status: 'verifying'; expiresAt: number; requestId: number }
  | { status: 'verified'; loginId: string };

type CodeValidation = { messageKey: string; state: 'success' | 'error' };

interface RecoveryState {
  account: Account;
  code: string;
  verification: Verification;
  // Code edits and navigation can invalidate a response while its request is still in flight.
  pendingVerificationAccounts: ReadonlySet<string>;
}

const initialState: RecoveryState = {
  account: { email: '', loginId: '' },
  code: '',
  verification: { status: 'idle' },
  pendingVerificationAccounts: new Set<string>(),
};

const CODE_ERRORS: Partial<Record<string, string>> = {
  AUTH4221: 'auth.register.basic.error.codeWrong',
  AUTH4291: 'auth.register.basic.error.codeExpired',
  AUTH4292: 'auth.register.basic.error.codeExceeded',
};

// Include the request ID in useApiMutation's deduplication key for retries with the same input.
const sendRecoveryCode = (mode: RecoveryMode, { email, loginId }: Account, _requestId: number) =>
  mode === 'findId'
    ? sendFindLoginIdCode(email.trim().toLowerCase())
    : sendFindPasswordCode(loginId, email);

const verifyRecoveryCode = async (
  mode: RecoveryMode,
  { email, loginId }: Account,
  code: string,
  _requestId: number
) => {
  if (mode === 'findId') return findLoginId(email, code);
  await verifyPasswordResetCode(loginId, email, code);
  return { loginId };
};

const getSendErrorKey = (mode: RecoveryMode, error: unknown) => {
  if (mode === 'findPassword') {
    return error instanceof AuthApiError
      ? 'auth.findPassword.error.generic'
      : 'common.networkError';
  }
  return error instanceof AuthApiError && error.code === 'AUTH4041'
    ? 'auth.findId.error.emailNotFound'
    : 'auth.register.basic.error.sendError';
};

const hasRequiredInput = (mode: RecoveryMode, { email, loginId }: Account) =>
  Boolean(email.trim() && (mode === 'findId' || loginId.trim()));

const getAccountKey = (mode: RecoveryMode, { email, loginId }: Account) =>
  JSON.stringify([email.trim().toLowerCase(), mode === 'findPassword' ? loginId : '']);

const formatCountdown = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
};

const useAccountRecoveryVerification = (mode: RecoveryMode) => {
  const sendCode = useApiMutation(sendRecoveryCode);
  const verifyCode = useApiMutation(verifyRecoveryCode);
  const [state, setState] = useState(initialState);
  const [countdown, setCountdown] = useState(0);
  const stateRef = useRef(initialState);
  const focused = useRef(false);
  const requestSequence = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Event handlers and response guards need the current snapshot before React renders again.
  const commit = useCallback((next: RecoveryState) => {
    stateRef.current = next;
    if (focused.current) setState(next);
  }, []);

  const stopTimer = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const syncCountdown = useCallback(
    (expiresAt = 0) => {
      stopTimer();
      const tick = () => {
        const remaining = expiresAt - Date.now();
        setCountdown(Math.max(0, Math.ceil(remaining / 1000)));
        timer.current = remaining > 0 ? setTimeout(tick, Math.min(remaining, 1000)) : null;
      };
      tick();
    },
    [stopTimer]
  );

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      const { current } = stateRef;
      const { verification } = current;
      if (verification.status === 'sending') {
        commit({ ...current, verification: { status: 'idle' } });
      } else if (verification.status === 'verifying') {
        commit({ ...current, verification: { status: 'sent', expiresAt: verification.expiresAt } });
      } else {
        commit(current);
      }
      syncCountdown('expiresAt' in verification ? verification.expiresAt : undefined);
      return () => {
        focused.current = false;
        stopTimer();
      };
    }, [commit, stopTimer, syncCountdown])
  );

  const updateAccount = (field: keyof Account, value: string) => {
    const { current } = stateRef;
    const { account } = current;
    if (account[field] === value) return;
    commit({
      ...current,
      account: { ...account, [field]: value },
      code: '',
      verification: { status: 'idle' },
    });
    syncCountdown();
  };

  const updateCode = (value: string) => {
    const { current } = stateRef;
    const { verification } = current;
    if (!('expiresAt' in verification) || current.code === value) return;
    commit({
      ...current,
      code: value,
      verification: { status: 'sent', expiresAt: verification.expiresAt },
    });
  };

  const nextRequestId = () => {
    requestSequence.current += 1;
    return requestSequence.current;
  };

  const isCurrentRequest = (requestId: number) => {
    const { verification } = stateRef.current;
    return focused.current && 'requestId' in verification && verification.requestId === requestId;
  };

  const send = async () => {
    const { current } = stateRef;
    const { account, verification, pendingVerificationAccounts } = current;
    if (
      !focused.current ||
      !hasRequiredInput(mode, account) ||
      verification.status === 'sending' ||
      pendingVerificationAccounts.has(getAccountKey(mode, account))
    ) {
      return;
    }
    if (verification.status === 'sent' && verification.expiresAt > Date.now()) return;

    const requestId = nextRequestId();
    commit({ ...current, code: '', verification: { status: 'sending', requestId } });
    syncCountdown();
    try {
      const { codeTtlSeconds } = await sendCode(mode, account, requestId);
      if (!isCurrentRequest(requestId)) return;
      const expiresAt = Date.now() + codeTtlSeconds * 1000;
      commit({ ...stateRef.current, verification: { status: 'sent', expiresAt } });
      syncCountdown(expiresAt);
    } catch (error) {
      if (!isCurrentRequest(requestId)) return;
      commit({
        ...stateRef.current,
        verification: { status: 'sendFailed', messageKey: getSendErrorKey(mode, error) },
      });
    }
  };

  const verify = async () => {
    const { current } = stateRef;
    const { account, code, verification, pendingVerificationAccounts } = current;
    const accountKey = getAccountKey(mode, account);
    if (
      !focused.current ||
      !code ||
      verification.status !== 'sent' ||
      pendingVerificationAccounts.has(accountKey) ||
      verification.expiresAt <= Date.now()
    ) {
      return;
    }
    const { expiresAt } = verification;
    if (!/^\d{6}$/.test(code)) {
      commit({
        ...current,
        verification: {
          status: 'sent',
          expiresAt,
          errorKey: 'auth.register.basic.error.codeFormat',
        },
      });
      return;
    }

    const requestId = nextRequestId();
    commit({
      ...current,
      verification: { status: 'verifying', expiresAt, requestId },
      pendingVerificationAccounts: new Set(pendingVerificationAccounts).add(accountKey),
    });
    let result: Verification;
    try {
      const { loginId } = await verifyCode(mode, account, code, requestId);
      result = { status: 'verified', loginId };
    } catch (error) {
      const errorKey = error instanceof AuthApiError ? CODE_ERRORS[error.code] : undefined;
      result = {
        status: 'sent',
        expiresAt,
        errorKey: errorKey ?? 'auth.register.basic.error.verifyError',
      };
    }

    const { current: latest } = stateRef;
    const remaining = new Set(latest.pendingVerificationAccounts);
    remaining.delete(accountKey);
    const isCurrent = isCurrentRequest(requestId);
    commit({
      ...latest,
      verification: isCurrent ? result : latest.verification,
      pendingVerificationAccounts: remaining,
    });
    if (isCurrent && result.status === 'verified') syncCountdown();
  };

  const getVerifiedAccount = () => {
    const { account, verification } = stateRef.current;
    if (!focused.current || verification.status !== 'verified') return null;
    return { email: account.email.trim().toLowerCase(), loginId: verification.loginId };
  };

  const { account, code, verification, pendingVerificationAccounts } = state;
  const sending = verification.status === 'sending';
  const verifying = pendingVerificationAccounts.has(getAccountKey(mode, account));
  const emailVerified = verification.status === 'verified';
  const codeSent = 'expiresAt' in verification || emailVerified;
  const codeExpired = verification.status === 'sent' && countdown === 0;
  let codeValidation: CodeValidation | undefined;
  if (emailVerified) {
    codeValidation = { messageKey: 'auth.register.basic.error.emailVerified', state: 'success' };
  } else if (verification.status === 'sent' && !verifying) {
    const messageKey = codeExpired
      ? 'auth.register.basic.error.codeExpired'
      : verification.errorKey;
    if (messageKey) codeValidation = { messageKey, state: 'error' };
  }

  return {
    ...account,
    code,
    codeSent,
    emailVerified,
    codeValidation,
    sendErrorKey: verification.status === 'sendFailed' ? verification.messageKey : undefined,
    countdownLabel: countdown > 0 ? formatCountdown(countdown) : undefined,
    sending,
    verifying,
    canSend: hasRequiredInput(mode, account) && !sending && !verifying && countdown === 0,
    canVerify: verification.status === 'sent' && Boolean(code) && !verifying && !codeExpired,
    updateAccount,
    updateCode,
    send,
    verify,
    getVerifiedAccount,
  };
};

export default useAccountRecoveryVerification;
