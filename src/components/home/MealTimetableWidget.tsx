import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { getMealsForChild, getPeriodsForChild } from '../../api/meal';
import colors from '../../constants/colors';
import useCurrentDate from '../../hooks/useCurrentDate';
import { useChildrenQuery, useSchoolMealTimetableQueries } from '../../query/resources';
import { hasBlockingQueryError } from '../../query/state';
import MealTimetableQueryContent from '../meal-timetable/MealTimetableQueryContent';
import MealCard from './MealCard';
import styles from './mealTimetableWidget.styles';
import TimetableCard from './TimetableCard';

const CARD_GAP = 16;
const HORIZONTAL_PADDING = 40;

const MealTimetableWidget = () => {
  const { t } = useTranslation();
  const childrenQuery = useChildrenQuery();
  const childItems = hasBlockingQueryError(childrenQuery) ? [] : (childrenQuery.data ?? []);
  const { width: screenWidth, fontScale } = useWindowDimensions();
  const [cardsWidth, setCardsWidth] = useState<number | null>(null);
  const cardWidth = Math.max(0, ((cardsWidth ?? screenWidth - HORIZONTAL_PADDING) - CARD_GAP) / 2);
  const today = useCurrentDate();
  const { mealQuery, timetableQuery } = useSchoolMealTimetableQueries(
    childItems,
    [today, today],
    [today, today]
  );
  const mealsByChildId = new Map(
    childItems.map((child) => [child.id, getMealsForChild(mealQuery.data ?? [], child, today)])
  );
  const timetablesByChildId = new Map(
    childItems.map((child) => [
      child.id,
      getPeriodsForChild(timetableQuery.data ?? [], child, today),
    ])
  );

  if (!childItems.length && !childrenQuery.isPending && !childrenQuery.error) return null;

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{t('mealTimetable.sectionTitle')}</Text>
        <TouchableOpacity onPress={() => router.push('/meal-timetable')} activeOpacity={0.7}>
          <View style={styles.viewAllRow}>
            <Text style={styles.viewAllText}>{t('mealTimetable.viewAll')}</Text>
            <Ionicons name="chevron-forward" size={14} color={colors.text.secondary} />
          </View>
        </TouchableOpacity>
      </View>
      <MealTimetableQueryContent query={childrenQuery}>
        {childItems.length > 0 && (
          <View
            style={styles.cardsRow}
            onLayout={(event) => setCardsWidth(event.nativeEvent.layout.width)}
          >
            <MealCard
              cardWidth={cardWidth}
              items={childItems}
              mealsByChildId={mealsByChildId}
              query={mealQuery}
              fontScale={fontScale}
            />
            <TimetableCard
              cardWidth={cardWidth}
              items={childItems}
              timetablesByChildId={timetablesByChildId}
              query={timetableQuery}
              fontScale={fontScale}
            />
          </View>
        )}
      </MealTimetableQueryContent>
    </View>
  );
};

export default MealTimetableWidget;
