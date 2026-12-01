import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import colors from '../../constants/colors';
import { useChildSchoolClasses } from '../../hooks/child/useChildSchool';
import type { ChildInfo } from '../../types/child';
import type { SchoolResult } from '../../types/school';
import cardStyles from './childCardStyles';

interface ClassPickerProps {
  selectedSchool: SchoolResult | null;
  grade: number | null;
  className: string | null;
  onUpdate: (updates: Partial<ChildInfo>) => void;
}

export const ClassPicker = ({ selectedSchool, grade, className, onUpdate }: ClassPickerProps) => {
  const { t } = useTranslation();
  const { classes, isLoading, isWaitingForConnection, showButtons, showInput, showCurrentClass } =
    useChildSchoolClasses(selectedSchool, grade, className, onUpdate);

  return (
    <View style={cardStyles.section}>
      <Text style={cardStyles.sectionLabel}>{t('auth.register.child.className')}</Text>
      {!isLoading && (!selectedSchool || grade === null) && (
        <View style={cardStyles.classPickerPlaceholder} />
      )}
      {(isLoading || isWaitingForConnection) && (
        <View style={cardStyles.classLoadingRow}>
          {showCurrentClass && className ? (
            <View
              style={[
                cardStyles.gradeButton,
                cardStyles.classButton,
                cardStyles.gradeButtonSelected,
              ]}
            >
              <Text style={[cardStyles.gradeText, cardStyles.gradeTextSelected]}>{className}</Text>
            </View>
          ) : null}
          {isLoading && <ActivityIndicator size="small" color={colors.primary[400]} />}
          {isWaitingForConnection && (
            <Text style={cardStyles.classConnectionMessage} accessibilityLiveRegion="polite">
              {t('common.waitingConnection')}
            </Text>
          )}
        </View>
      )}
      {showButtons && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={cardStyles.gradeList}
        >
          {classes.map((item) => {
            const selected = className === item.className;
            return (
              <TouchableOpacity
                key={`${item.academicYear}-${item.className}`}
                style={[
                  cardStyles.gradeButton,
                  cardStyles.classButton,
                  selected && cardStyles.gradeButtonSelected,
                ]}
                onPress={() => onUpdate({ className: item.className })}
                activeOpacity={0.75}
              >
                <Text style={[cardStyles.gradeText, selected && cardStyles.gradeTextSelected]}>
                  {item.className}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}
      {showInput && (
        <View>
          <TextInput
            style={cardStyles.nameInput}
            placeholder={t('auth.register.child.classNamePlaceholder')}
            placeholderTextColor={colors.gray[200]}
            value={className ?? ''}
            onChangeText={(text) => onUpdate({ className: text })}
            returnKeyType="done"
          />
          <View style={cardStyles.nameDivider} />
        </View>
      )}
    </View>
  );
};
