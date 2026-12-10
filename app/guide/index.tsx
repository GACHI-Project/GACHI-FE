import { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  TextInput,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Header from '../../src/components/common/Header';
import QueryNotice from '../../src/components/common/QueryNotice';
import GuideFaqAnswer from '../../src/components/guide/GuideFaqAnswer';
import colors from '../../src/constants/colors';
import layout from '../../src/constants/layout';
import styles from '../../src/styles/guide/guideScreen';
import useGuideData from '../../src/hooks/guide/useGuideData';
import useGuideSearch from '../../src/hooks/guide/useGuideSearch';
import useGuideFaqExpand from '../../src/hooks/guide/useGuideFaqExpand';
import { hasBlockingQueryError } from '../../src/query/state';

const CATEGORY_EMOJIS = [
  ['📄', '📅', '🏫', '🍱'],
  ['🎒', '📚', '📝', '💬'],
  ['🏥', '📐', '🌐', '🐣'],
];

const KEY_TO_ENUM: Record<string, string> = {
  documents: 'DOCUMENTS',
  attendance: 'ATTENDANCE',
  events: 'SCHOOL_EVENTS',
  meals: 'MEALS',
  afterschool: 'AFTERSCHOOL',
  subjects: 'CURRICULUM',
  grades: 'GRADES',
  teacher: 'TEACHER_COMMUNICATION',
  health: 'HEALTH_SAFETY',
  rules: 'SCHOOL_RULES',
  multicultural: 'MULTICULTURAL',
  enrollment: 'ADMISSION',
};

interface CategoryItem {
  name: string;
  key: string;
}

interface Section {
  label: string;
  categories: CategoryItem[];
}

const GuideScreen = () => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();

  const rawSections = t('guide.sections', { returnObjects: true });
  const sections = Array.isArray(rawSections) ? (rawSections as Section[]) : [];

  const [isSearching, setIsSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<TextInput>(null);

  const { categories, popularFaqs, loading, loadError } = useGuideData();
  const { search, query, isDebouncing } = useGuideSearch(searchQuery);
  const { expandedId, detailQuery, handleExpand, clearExpand } = useGuideFaqExpand();

  const categoryMap = new Map<string, number>(categories.map((c) => [c.category, c.count]));

  useEffect(() => {
    if (!isSearching) return undefined;
    const timer = setTimeout(() => searchInputRef.current?.focus(), 100);
    return () => clearTimeout(timer);
  }, [isSearching]);

  const openSearch = () => {
    clearExpand();
    setIsSearching(true);
  };

  const closeSearch = () => {
    setIsSearching(false);
    setSearchQuery('');
    clearExpand();
  };

  const handleSearchChange = (text: string) => {
    setSearchQuery(text);
    clearExpand();
  };

  const renderSearchContent = () => {
    if (!search) {
      return <Text style={styles.searchEmptyText}>{t('guide.searchHint')}</Text>;
    }
    if (isDebouncing || query.isLoading) {
      return <QueryNotice loading />;
    }
    if (query.isPaused && query.data === undefined) {
      return <QueryNotice loading message={t('common.waitingConnection')} />;
    }
    if (query.isSuccess && query.data.length === 0) {
      return <Text style={styles.searchEmptyText}>{t('guide.searchEmpty')}</Text>;
    }

    const showResults = !!query.data?.length && !hasBlockingQueryError(query);
    const notice = query.error && (
      <QueryNotice
        message={t(showResults ? 'common.refreshFailed' : 'guide.searchFailed')}
        onRetry={() => {
          void query.refetch({ cancelRefetch: false });
        }}
        retrying={query.isFetching || query.isPaused}
      />
    );
    if (!showResults) return notice;

    return (
      <FlatList
        data={query.data}
        keyExtractor={(item) => String(item.faqId)}
        ListHeaderComponent={notice}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.searchResultsList,
          { paddingBottom: insets.bottom + layout.screenPaddingBottom },
        ]}
        renderItem={({ item }) => {
          const expanded = expandedId === item.faqId;

          return (
            <View style={[styles.searchResultCard, expanded && styles.searchResultCardExpanded]}>
              <TouchableOpacity
                style={styles.searchResultHeader}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityState={{ expanded }}
                onPress={() => handleExpand(item.faqId)}
              >
                <Text style={styles.qaLabel}>Q.</Text>
                <Text
                  style={[
                    styles.searchResultQuestion,
                    expanded && styles.searchResultQuestionExpanded,
                  ]}
                >
                  {item.question}
                </Text>
                <Ionicons
                  name={expanded ? 'chevron-up' : 'chevron-down'}
                  size={18}
                  color={expanded ? colors.primary[400] : colors.gray[300]}
                />
              </TouchableOpacity>
              {expanded && (
                <>
                  <View style={styles.searchResultDivider} />
                  <GuideFaqAnswer query={detailQuery} textStyle={styles.searchResultAnswer} />
                </>
              )}
            </View>
          );
        }}
      />
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerWrap}>
        <Header title="" />
      </View>

      {isSearching ? (
        <View style={styles.searchActiveContainer}>
          <View style={styles.searchActiveBar}>
            <Ionicons name="search-outline" size={18} color={colors.gray[300]} />
            <TextInput
              ref={searchInputRef}
              style={styles.searchInput}
              value={searchQuery}
              onChangeText={handleSearchChange}
              placeholder={t('guide.searchPlaceholder')}
              placeholderTextColor={colors.gray[300]}
              returnKeyType="search"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => handleSearchChange('')} hitSlop={8}>
                <Ionicons name="close-circle" size={18} color={colors.gray[300]} />
              </TouchableOpacity>
            )}
          </View>
          <TouchableOpacity onPress={closeSearch} hitSlop={8}>
            <Text style={styles.searchCancelText}>{t('common.cancel')}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {isSearching ? (
        <View style={styles.searchResultsContainer}>{renderSearchContent()}</View>
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: insets.bottom + layout.screenPaddingBottom },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.topSection}>
            <Text style={styles.title}>{t('guide.title')}</Text>
            <Text style={styles.subtitle}>{t('guide.subtitle')}</Text>
            <TouchableOpacity
              style={styles.searchBar}
              activeOpacity={0.7}
              accessibilityRole="search"
              onPress={openSearch}
            >
              <Ionicons name="search-outline" size={18} color={colors.gray[300]} />
              <Text style={styles.searchPlaceholder}>{t('guide.searchPlaceholder')}</Text>
            </TouchableOpacity>
          </View>

          {loadError && <Text style={styles.searchEmptyText}>{t('guide.loadFailed')}</Text>}

          <View style={styles.section}>
            <Text style={styles.sectionLabel}>{t('guide.popularTitle')}</Text>
            {loading ? (
              <ActivityIndicator color={colors.primary[400]} style={styles.detailSpinner} />
            ) : (
              popularFaqs.map((faq) => {
                const expanded = expandedId === faq.faqId;
                return (
                  <View key={faq.faqId} style={styles.popularCard}>
                    <TouchableOpacity
                      style={styles.popularHeader}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityState={{ expanded }}
                      onPress={() => handleExpand(faq.faqId)}
                    >
                      <Text style={styles.popularQ}>Q.</Text>
                      <Text style={styles.popularText}>{faq.question}</Text>
                      <Ionicons
                        name={expanded ? 'chevron-up' : 'chevron-down'}
                        size={16}
                        color={expanded ? colors.primary[400] : colors.gray[300]}
                      />
                    </TouchableOpacity>
                    {expanded && (
                      <>
                        <View style={styles.searchResultDivider} />
                        <GuideFaqAnswer query={detailQuery} textStyle={styles.searchResultAnswer} />
                      </>
                    )}
                  </View>
                );
              })
            )}
          </View>

          {sections.map((section, sectionIndex) => (
            <View key={section.label} style={styles.section}>
              <Text style={styles.sectionLabel}>{section.label}</Text>
              <View style={styles.categoryGrid}>
                {section.categories.map((cat, catIndex) => {
                  const categoryEnum = KEY_TO_ENUM[cat.key];
                  const count = categoryEnum ? (categoryMap.get(categoryEnum) ?? 0) : 0;
                  const emoji = CATEGORY_EMOJIS[sectionIndex]?.[catIndex] ?? '📌';
                  return (
                    <TouchableOpacity
                      key={cat.key}
                      style={styles.categoryCard}
                      activeOpacity={0.7}
                      onPress={() => {
                        if (!categoryEnum) return;
                        router.push({
                          pathname: '/guide/[category]',
                          params: { category: cat.name, categoryEnum, emoji },
                        });
                      }}
                    >
                      <Text style={styles.categoryEmoji}>{emoji}</Text>
                      <View style={styles.categoryTexts}>
                        <Text style={styles.categoryName}>{cat.name}</Text>
                        {loading ? (
                          <ActivityIndicator size="small" color={colors.primary[300]} />
                        ) : (
                          <Text style={styles.categoryCount}>
                            {t('guide.questionCount', { count })}
                          </Text>
                        )}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
};

export default GuideScreen;
