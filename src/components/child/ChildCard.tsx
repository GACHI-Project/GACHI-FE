import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { CALENDAR_COLORS, GRADES } from '../../constants/child';
import colors from '../../constants/colors';
import type { ChildInfo } from '../../types/child';
import { ClassPicker } from './ClassPicker';
import { SchoolPicker } from './SchoolPicker';
import cardStyles from './childCardStyles';

interface GradePickerProps {
  grade: number | null;
  onUpdate: (updates: Partial<ChildInfo>) => void;
}

const GradePicker = ({ grade, onUpdate }: GradePickerProps) => {
  const { t } = useTranslation();
  return (
    <View style={cardStyles.section}>
      <Text style={cardStyles.sectionLabel}>{t('auth.register.child.grade')}</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={cardStyles.gradeList}
      >
        {GRADES.map((g) => {
          const selected = grade === g;
          return (
            <TouchableOpacity
              key={g}
              style={[cardStyles.gradeButton, selected && cardStyles.gradeButtonSelected]}
              onPress={() => onUpdate({ grade: selected ? null : g, className: null })}
              activeOpacity={0.75}
            >
              <Text style={[cardStyles.gradeText, selected && cardStyles.gradeTextSelected]}>
                {t('common.grade', { grade: g })}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
};

interface ColorPickerProps {
  calendarColor: string | null;
  onUpdate: (updates: Partial<ChildInfo>) => void;
}

const ColorPicker = ({ calendarColor, onUpdate }: ColorPickerProps) => {
  const { t } = useTranslation();
  return (
    <View style={cardStyles.section}>
      <Text style={cardStyles.sectionLabel}>{t('auth.register.child.calendarColor')}</Text>
      <View style={cardStyles.colorRow}>
        {CALENDAR_COLORS.map((color) => {
          const selected = calendarColor === color;
          return (
            <TouchableOpacity
              key={color}
              style={[cardStyles.colorCircle, { backgroundColor: color }]}
              onPress={() => onUpdate({ calendarColor: color })}
              activeOpacity={0.8}
            >
              {selected && <Ionicons name="checkmark" size={15} color="#FFFFFF" />}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

interface ChildCardProps {
  child: ChildInfo;
  title: string;
  variant?: 'register' | 'edit';
  onUpdate: (updates: Partial<ChildInfo>) => void;
  onDelete?: () => void;
}

export const ChildCard = ({
  child,
  title,
  variant = 'register',
  onUpdate,
  onDelete,
}: ChildCardProps) => {
  const { t } = useTranslation();
  return (
    <View style={[cardStyles.card, variant === 'edit' && cardStyles.cardEdit]}>
      <View style={cardStyles.profileRow}>
        <View
          style={[
            cardStyles.profileCircle,
            { backgroundColor: child.calendarColor ?? colors.gray[200] },
          ]}
        />
        <Text style={cardStyles.orderLabel}>{title}</Text>
        {onDelete && (
          <TouchableOpacity
            style={cardStyles.deleteButton}
            onPress={onDelete}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="close" size={13} color={colors.gray[200]} />
          </TouchableOpacity>
        )}
      </View>

      <View style={cardStyles.section}>
        <Text style={cardStyles.sectionLabel}>{t('auth.register.child.childName')}</Text>
        <TextInput
          style={cardStyles.nameInput}
          placeholder={t('auth.register.child.childNamePlaceholder')}
          placeholderTextColor={colors.gray[200]}
          value={child.name}
          onChangeText={(text) => onUpdate({ name: text })}
          returnKeyType="done"
        />
        <View style={cardStyles.nameDivider} />
      </View>

      <SchoolPicker
        selectedSchool={child.selectedSchool}
        schoolQuery={child.schoolQuery}
        onUpdate={onUpdate}
      />

      <GradePicker grade={child.grade} onUpdate={onUpdate} />

      <ClassPicker
        selectedSchool={child.selectedSchool}
        grade={child.grade}
        className={child.className}
        onUpdate={onUpdate}
      />

      <ColorPicker calendarColor={child.calendarColor} onUpdate={onUpdate} />
    </View>
  );
};
