import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import FormField from '../../src/components/auth/FormField';
import { PrimaryButton } from '../../src/components/common/Button';
import colors from '../../src/constants/colors';
import fonts from '../../src/constants/fonts';
import layout from '../../src/constants/layout';
import useAccountRecoveryVerification from '../../src/hooks/auth/useAccountRecoveryVerification';

const FindPasswordScreen = () => {
  const { t } = useTranslation();
  const {
    loginId,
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
  } = useAccountRecoveryVerification('findPassword');

  const handleSubmit = () => {
    const account = getVerifiedAccount();
    if (!account) return;
    router.push({ pathname: '/(auth)/reset-password', params: account });
  };

  return (
    <View style={styles.container}>
      <TouchableOpacity
        style={styles.backButton}
        onPress={() => router.back()}
        accessibilityRole="button"
        accessibilityLabel={t('common.back')}
      >
        <Ionicons name="chevron-back" size={18} color={colors.gray[300]} />
      </TouchableOpacity>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.titleSection}>
          <Text style={styles.title}>{t('auth.findPassword.title')}</Text>
          <Text style={styles.subtitle}>{t('auth.findPassword.subtitle')}</Text>
        </View>

        <View style={styles.form}>
          <FormField
            label={t('auth.findPassword.id')}
            value={loginId}
            onChangeText={(value) => updateAccount('loginId', value)}
            validationMessage={codeSent ? t('auth.findPassword.idFound') : undefined}
            validationState={codeSent ? 'success' : undefined}
          />

          <FormField
            label={t('auth.findPassword.email')}
            value={email}
            onChangeText={(value) => updateAccount('email', value)}
            keyboardType="email-address"
            rightButton={{
              label: sending
                ? t('auth.findPassword.sending')
                : (countdownLabel ?? t('auth.findPassword.send')),
              onPress: send,
              disabled: !canSend,
            }}
            validationMessage={codeSent ? t('auth.register.basic.error.codeSent') : undefined}
            validationState={codeSent ? 'success' : undefined}
          />

          {codeSent && (
            <FormField
              label={t('auth.findPassword.code')}
              value={code}
              onChangeText={updateCode}
              editable={!emailVerified}
              keyboardType="number-pad"
              rightButton={{
                label: verifying
                  ? t('auth.findPassword.verifying')
                  : t('auth.findPassword.confirm'),
                onPress: verify,
                disabled: !canVerify,
              }}
              validationMessage={codeValidation ? t(codeValidation.messageKey) : undefined}
              validationState={codeValidation?.state}
            />
          )}

          {sendErrorKey && <Text style={styles.errorText}>{t(sendErrorKey)}</Text>}

          <PrimaryButton
            label={t('auth.findPassword.submit')}
            onPress={handleSubmit}
            disabled={!emailVerified}
          />

          <TouchableOpacity
            onPress={() => router.push('/(auth)/find-id')}
            accessibilityRole="button"
            accessibilityLabel={t('auth.findPassword.goFindId')}
          >
            <Text style={styles.linkText}>
              {t('auth.findPassword.forgotId')}
              {'  '}
              <Text style={styles.linkHighlight}>{t('auth.findPassword.goFindId')}</Text>
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
};

export default FindPasswordScreen;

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
  errorText: {
    fontSize: 13,
    fontFamily: fonts.medium,
    color: colors.text.red,
    textAlign: 'center',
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
