import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import FormField from '../../src/components/auth/FormField';
import { PrimaryButton } from '../../src/components/common/Button';
import colors from '../../src/constants/colors';
import fonts from '../../src/constants/fonts';
import layout from '../../src/constants/layout';
import useAccountRecoveryVerification from '../../src/hooks/auth/useAccountRecoveryVerification';

const FindIdScreen = () => {
  const { t } = useTranslation();
  const {
    email,
    code,
    codeSent,
    emailVerified,
    codeValidation,
    sendErrorKey,
    countdownLabel,
    sending,
    verifying,
    canSend,
    canVerify,
    updateAccount,
    updateCode,
    send,
    verify,
    getVerifiedAccount,
  } = useAccountRecoveryVerification('findId');
  const [foundId, setFoundId] = useState('');
  const emailMessageKey =
    sendErrorKey ?? (codeSent ? 'auth.register.basic.error.codeSent' : undefined);
  const emailErrorState = sendErrorKey ? 'error' : undefined;

  const handleFindId = () => {
    const account = getVerifiedAccount();
    if (account?.loginId) setFoundId(account.loginId);
  };

  return (
    <View style={styles.container}>
      {!foundId && (
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel={t('common.back')}
        >
          <Ionicons name="chevron-back" size={18} color={colors.gray[300]} />
        </TouchableOpacity>
      )}

      <ScrollView
        contentContainerStyle={foundId ? styles.scrollContentCentered : styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {!foundId && (
          <View style={styles.titleSection}>
            <Text style={styles.title}>{t('auth.findId.title')}</Text>
            <Text style={styles.subtitle}>{t('auth.findId.subtitle')}</Text>
          </View>
        )}

        {foundId ? (
          <View style={styles.form}>
            <View style={styles.checkCircleWrap}>
              <View style={styles.checkCircle}>
                <Ionicons name="checkmark" size={40} color={colors.text.white} />
              </View>
              <Text style={styles.foundTitle}>{t('auth.findId.foundTitle')}</Text>
              <Text style={styles.foundDesc}>{t('auth.findId.foundDesc')}</Text>
            </View>

            <View style={styles.idCard}>
              <Text style={styles.idCardLabel}>{t('auth.findId.idLabel')}</Text>
              <Text style={styles.idCardValue}>{foundId}</Text>
            </View>

            <PrimaryButton
              label={t('auth.findId.goLogin')}
              onPress={() => router.replace('/(auth)/login')}
            />

            <TouchableOpacity
              onPress={() => router.replace('/(auth)/find-password')}
              accessibilityRole="button"
              accessibilityLabel={t('auth.findId.goFindPassword')}
            >
              <Text style={styles.linkText}>
                {t('auth.findId.forgotPassword')}
                {'  '}
                <Text style={styles.linkHighlight}>{t('auth.findId.goFindPassword')}</Text>
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.form}>
            <FormField
              label={t('auth.findId.email')}
              value={email}
              onChangeText={(value) => updateAccount('email', value)}
              keyboardType="email-address"
              rightButton={{
                label: sending
                  ? t('auth.findId.sending')
                  : (countdownLabel ?? t('auth.findId.send')),
                onPress: send,
                disabled: !canSend,
              }}
              validationMessage={emailMessageKey ? t(emailMessageKey) : undefined}
              validationState={codeSent ? 'success' : emailErrorState}
            />

            {codeSent && (
              <FormField
                label={t('auth.findId.code')}
                value={code}
                onChangeText={updateCode}
                editable={!emailVerified}
                keyboardType="number-pad"
                rightButton={{
                  label: verifying ? t('auth.findId.verifying') : t('auth.findId.confirm'),
                  onPress: verify,
                  disabled: !canVerify,
                }}
                validationMessage={codeValidation ? t(codeValidation.messageKey) : undefined}
                validationState={codeValidation?.state}
              />
            )}

            <PrimaryButton
              label={t('auth.findId.submit')}
              onPress={handleFindId}
              disabled={!emailVerified}
            />

            <TouchableOpacity
              onPress={() => router.push('/(auth)/find-password')}
              accessibilityRole="button"
              accessibilityLabel={t('auth.findId.goFindPassword')}
            >
              <Text style={styles.linkText}>
                {t('auth.findId.forgotPassword')}
                {'  '}
                <Text style={styles.linkHighlight}>{t('auth.findId.goFindPassword')}</Text>
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </View>
  );
};

export default FindIdScreen;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.text.white,
    paddingTop: layout.screenHeaderOffset,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.gray[200],
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: layout.screenPaddingHorizontal,
    marginBottom: 8,
  },
  scrollContent: {
    paddingHorizontal: layout.screenPaddingHorizontal,
    paddingTop: layout.screenPaddingTop,
    paddingBottom: layout.screenPaddingBottom,
    gap: 30,
  },
  scrollContentCentered: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: layout.screenPaddingHorizontal,
    paddingBottom: layout.screenPaddingBottom,
    gap: 30,
  },
  titleSection: {
    gap: 6,
  },
  title: {
    fontSize: 26,
    fontFamily: fonts.bold,
    color: colors.text.primary,
  },
  subtitle: {
    fontSize: 13,
    fontFamily: fonts.regular,
    color: colors.text.secondary,
  },
  form: {
    gap: 18,
  },
  checkCircleWrap: {
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  checkCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.primary[400],
    alignItems: 'center',
    justifyContent: 'center',
  },
  foundTitle: {
    fontSize: 20,
    fontFamily: fonts.bold,
    color: colors.text.primary,
    textAlign: 'center',
  },
  foundDesc: {
    fontSize: 14,
    fontFamily: fonts.regular,
    color: colors.text.secondary,
    textAlign: 'center',
  },
  idCard: {
    width: '100%',
    backgroundColor: colors.primary[0],
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.primary[200],
    paddingVertical: 20,
    paddingHorizontal: 20,
    gap: 4,
  },
  idCardLabel: {
    fontSize: 12,
    fontFamily: fonts.medium,
    color: colors.text.secondary,
  },
  idCardValue: {
    fontSize: 18,
    fontFamily: fonts.semiBold,
    color: colors.primary[500],
  },
  linkText: {
    fontSize: 14,
    fontFamily: fonts.regular,
    color: colors.text.primary,
    textAlign: 'center',
  },
  linkHighlight: {
    fontFamily: fonts.semiBold,
    color: colors.primary[500],
  },
});
