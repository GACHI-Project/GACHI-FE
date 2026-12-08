import { TouchableOpacity, Text, StyleSheet, ViewStyle } from 'react-native';
import colors from '../../constants/colors';
import fonts from '../../constants/fonts';

interface ButtonProps {
  testID?: string;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  style?: ViewStyle;
}

export const PrimaryButton = ({ label, onPress, disabled = false, style, testID }: ButtonProps) => (
  <TouchableOpacity
    testID={testID}
    style={[styles.primary, disabled && styles.primaryDisabled, style]}
    onPress={onPress}
    disabled={disabled}
    activeOpacity={0.8}
  >
    <Text style={styles.primaryLabel}>{label}</Text>
  </TouchableOpacity>
);

export const SecondaryButton = ({
  label,
  onPress,
  disabled = false,
  style,
  testID,
}: ButtonProps) => (
  <TouchableOpacity
    testID={testID}
    style={[styles.secondary, disabled && styles.secondaryDisabled, style]}
    onPress={onPress}
    disabled={disabled}
    activeOpacity={0.7}
  >
    <Text style={styles.secondaryLabel}>{label}</Text>
  </TouchableOpacity>
);

const styles = StyleSheet.create({
  primary: {
    backgroundColor: colors.primary[400],
    borderRadius: 14,
    paddingVertical: 18,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryDisabled: {
    backgroundColor: colors.primary[200],
  },
  primaryLabel: {
    textAlign: 'center',
    flexShrink: 1,
    color: colors.text.white,
    fontSize: 16,
    fontFamily: fonts.bold,
  },
  secondary: {
    borderWidth: 1,
    borderColor: colors.gray[300],
    borderRadius: 14,
    paddingVertical: 18,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.text.white,
  },
  secondaryDisabled: {
    borderColor: colors.gray[200],
  },
  secondaryLabel: {
    textAlign: 'center',
    flexShrink: 1,
    color: colors.gray[300],
    fontSize: 16,
    fontFamily: fonts.semiBold,
  },
});
