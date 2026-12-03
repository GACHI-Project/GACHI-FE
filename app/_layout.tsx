import * as Font from 'expo-font';
import * as Notifications from 'expo-notifications';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import colors from '../src/constants/colors';
import useSessionEffects from '../src/auth/useSessionEffects';
import { initI18n } from '../src/i18n';
import { initScanSentry } from '../src/observability/sentry';
import QueryProvider from '../src/query/QueryProvider';
import { refreshUnreadCount } from '../src/utils/unreadCount';

initScanSentry();

SplashScreen.preventAutoHideAsync().catch(() => {});

if (Platform.OS === 'android') {
  Notifications.setNotificationChannelAsync('default', {
    name: 'default',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: colors.primary[400],
  });
}

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

// eslint-disable-next-line global-require, @typescript-eslint/no-require-imports
const FONTS = {
  'Pretendard-Regular': require('../assets/fonts/Pretendard-Regular.otf'),
  'Pretendard-Medium': require('../assets/fonts/Pretendard-Medium.otf'),
  'Pretendard-SemiBold': require('../assets/fonts/Pretendard-SemiBold.otf'),
  'Pretendard-Bold': require('../assets/fonts/Pretendard-Bold.otf'),
};

const RootLayout = () => {
  const [ready, setReady] = useState(false);
  useSessionEffects(ready);

  useEffect(() => {
    Promise.all([Font.loadAsync(FONTS), initI18n()]).finally(() => {
      setReady(true);
      SplashScreen.hideAsync().catch(() => {});
    });
  }, []);

  useEffect(() => {
    const syncUnreadCount = () => {
      void refreshUnreadCount().catch(() => {});
    };
    const receivedSub = Notifications.addNotificationReceivedListener(syncUnreadCount);
    const responseSub = Notifications.addNotificationResponseReceivedListener(syncUnreadCount);
    return () => {
      receivedSub.remove();
      responseSub.remove();
    };
  }, []);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <QueryProvider>
          <Stack screenOptions={{ headerShown: false }} />
        </QueryProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
};

export default RootLayout;

const styles = StyleSheet.create({
  root: { flex: 1 },
});
