import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Header from '../../src/components/common/Header';
import MealTimetableQueryContent from '../../src/components/meal-timetable/MealTimetableQueryContent';
import MealTimeline from '../../src/components/meal-timetable/MealTimeline';
import styles from '../../src/components/meal-timetable/styles';
import TimetableGrid from '../../src/components/meal-timetable/TimetableGrid';
import layout from '../../src/constants/layout';
import useMealTimetable from '../../src/hooks/meal/useMealTimetable';
import useSelectedChild from '../../src/hooks/meal/useSelectedChild';
import { useChildrenQuery } from '../../src/query/resources';
import { hasBlockingQueryError } from '../../src/query/state';

const MealTimetablePage = () => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const childrenQuery = useChildrenQuery();
  const childItems = hasBlockingQueryError(childrenQuery) ? [] : (childrenQuery.data ?? []);
  const { activeIdx, selectChild } = useSelectedChild(childItems);
  const [activeTab, setActiveTab] = useState<'timetable' | 'meal'>('timetable');
  const { timetableByDay, mealsByDay, periodCount, timetableQuery, mealQuery } = useMealTimetable(
    childItems,
    childItems[activeIdx]
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <Header title={t('mealTimetable.pageTitle')} />

      {childItems.length > 1 && (
        <View style={styles.childTabsWrap}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.childTabs}
          >
            {childItems.map((child, i) => (
              <TouchableOpacity
                key={child.id}
                style={[styles.childTab, i === activeIdx && styles.childTabActive]}
                onPress={() => selectChild(child.id)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ selected: i === activeIdx }}
              >
                <View style={[styles.childTabDot, { backgroundColor: child.colorCode }]} />
                <Text style={[styles.childTabText, i === activeIdx && styles.childTabTextActive]}>
                  {child.name}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tabItem, activeTab === 'timetable' && styles.tabItemActive]}
          onPress={() => setActiveTab('timetable')}
          activeOpacity={0.8}
        >
          <Text style={[styles.tabText, activeTab === 'timetable' && styles.tabTextActive]}>
            {t('mealTimetable.tabTimetable')}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabItem, activeTab === 'meal' && styles.tabItemActive]}
          onPress={() => setActiveTab('meal')}
          activeOpacity={0.8}
        >
          <Text style={[styles.tabText, activeTab === 'meal' && styles.tabTextActive]}>
            {t('mealTimetable.tabMeal')}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.contentArea}>
        <ScrollView
          style={styles.content}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: insets.bottom + layout.screenPaddingBottom },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <MealTimetableQueryContent query={childrenQuery}>
            {activeTab === 'timetable' ? (
              <MealTimetableQueryContent query={timetableQuery}>
                <TimetableGrid timetableByDay={timetableByDay} periodCount={periodCount} />
              </MealTimetableQueryContent>
            ) : (
              <MealTimetableQueryContent query={mealQuery}>
                <MealTimeline mealsByDay={mealsByDay} />
              </MealTimetableQueryContent>
            )}
          </MealTimetableQueryContent>
        </ScrollView>
      </View>
    </View>
  );
};

export default MealTimetablePage;
