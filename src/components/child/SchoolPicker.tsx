import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native';
import colors from '../../constants/colors';
import { useChildSchoolSearch } from '../../hooks/child/useChildSchool';
import type { ChildInfo } from '../../types/child';
import type { SchoolResult } from '../../types/school';
import cardStyles from './childCardStyles';

const formatSchoolMeta = (school: SchoolResult): string =>
  school.roadAddress || school.locationName || '';

interface SchoolPickerProps {
  selectedSchool: SchoolResult | null;
  schoolQuery: string;
  onUpdate: (updates: Partial<ChildInfo>) => void;
}

export const SchoolPicker = ({ selectedSchool, schoolQuery, onUpdate }: SchoolPickerProps) => {
  const { t } = useTranslation();
  const selectedAddress = selectedSchool ? formatSchoolMeta(selectedSchool) : '';
  const [focused, setFocused] = useState(false);
  const { results, isSearching } = useChildSchoolSearch(schoolQuery, selectedSchool);

  return (
    <View style={cardStyles.section}>
      <Text style={cardStyles.sectionLabel}>{t('auth.register.child.school')}</Text>

      {selectedSchool ? (
        <View style={cardStyles.schoolSelectedCard}>
          <View style={cardStyles.schoolLeft}>
            <View style={cardStyles.schoolIconBox}>
              <Ionicons name="school" size={15} color={colors.text.white} />
            </View>
            <View style={cardStyles.schoolInfo}>
              <Text style={cardStyles.schoolName}>{selectedSchool.schoolName}</Text>
              {selectedAddress ? (
                <Text style={cardStyles.schoolAddress}>{selectedAddress}</Text>
              ) : null}
            </View>
          </View>
          <TouchableOpacity
            onPress={() => onUpdate({ selectedSchool: null, schoolQuery: '', className: null })}
            activeOpacity={0.7}
          >
            <Text style={cardStyles.changeButtonText}>{t('common.change')}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View>
          <View style={[cardStyles.searchInputWrap, focused && cardStyles.searchInputWrapFocused]}>
            <Ionicons
              name="search"
              size={16}
              color={focused ? colors.primary[400] : colors.gray[300]}
              style={cardStyles.searchIcon}
            />
            <TextInput
              style={cardStyles.searchInput}
              placeholder={t('auth.register.child.schoolPlaceholder')}
              placeholderTextColor={colors.gray[200]}
              value={schoolQuery}
              onChangeText={(text) => onUpdate({ schoolQuery: text })}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              returnKeyType="search"
            />
          </View>

          {isSearching && (
            <ActivityIndicator
              size="small"
              color={colors.primary[400]}
              style={cardStyles.searchLoader}
            />
          )}

          {!isSearching && results.length > 0 && (
            <View style={cardStyles.searchResults}>
              {results.map((school, idx) => (
                <TouchableOpacity
                  key={`${school.officeCode}-${school.schoolCode}`}
                  style={[
                    cardStyles.searchResultItem,
                    idx < results.length - 1 && cardStyles.searchResultDivider,
                  ]}
                  onPress={() =>
                    onUpdate({ selectedSchool: school, schoolQuery: '', className: null })
                  }
                  activeOpacity={0.7}
                >
                  <View style={cardStyles.searchResultInner}>
                    <View style={cardStyles.schoolIconBoxLight}>
                      <Ionicons name="school" size={15} color={colors.primary[400]} />
                    </View>
                    <View style={cardStyles.schoolInfo}>
                      <Text style={cardStyles.searchResultName}>{school.schoolName}</Text>
                      <Text style={cardStyles.searchResultAddress}>{formatSchoolMeta(school)}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.gray[200]} />
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>
      )}
    </View>
  );
};
