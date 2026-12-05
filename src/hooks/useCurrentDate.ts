import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { fmt } from '../utils/date';

const getCurrentDate = () => fmt(new Date());

const subscribeToDate = (onDateChange: () => void) => {
  let timer: ReturnType<typeof setTimeout>;
  const scheduleMidnight = () => {
    const now = new Date();
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    timer = setTimeout(() => {
      scheduleMidnight();
      onDateChange();
    }, midnight.getTime() - now.getTime());
  };
  scheduleMidnight();
  const listener = AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      clearTimeout(timer);
      scheduleMidnight();
      onDateChange();
    }
  });
  return () => {
    clearTimeout(timer);
    listener.remove();
  };
};

const useCurrentDate = () => useSyncExternalStore(subscribeToDate, getCurrentDate, getCurrentDate);

export default useCurrentDate;
