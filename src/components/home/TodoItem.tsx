import { Ionicons } from '@expo/vector-icons';
import { memo, useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { TodayChecklistItem } from '../../api/checklist';
import colors from '../../constants/colors';
import ConfirmModal from '../common/ConfirmModal';
import styles from './taskCard.styles';

interface Props {
  item: TodayChecklistItem;
  isChecked: boolean;
  isPending: boolean;
  childColor: string;
  showDivider: boolean;
  onToggle: (id: number, currentChecked: boolean) => void;
}

const TodoItem = memo(
  ({ item, isChecked, isPending, childColor, showDivider, onToggle }: Props) => {
    const { t } = useTranslation();
    const [showDetail, setShowDetail] = useState(false);
    const { childName, newsletterTitle } = item;
    const closeDetail = () => setShowDetail(false);

    return (
      <View>
        <View style={[styles.todoRowLayout, styles.todoRow]}>
          <TouchableOpacity
            style={[styles.checkbox, isChecked && styles.checkboxChecked]}
            onPress={() => onToggle(item.checklistId, isChecked)}
            activeOpacity={0.7}
            disabled={isPending}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: isChecked, busy: isPending }}
            accessibilityLabel={item.content}
          >
            {isChecked && (
              <Text style={styles.checkMark} allowFontScaling={false}>
                ✓
              </Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.todoRowLayout, styles.todoDetails]}
            onPress={() => setShowDetail(true)}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <View style={styles.todoContent}>
              <Text style={[styles.todoTitle, isChecked && styles.todoTitleDone]} numberOfLines={2}>
                {item.content}
              </Text>
              {(childName || newsletterTitle) && (
                <View style={styles.todoMeta}>
                  {childName && (
                    <View
                      style={[
                        styles.childTag,
                        newsletterTitle && styles.childTagWithDocument,
                        { backgroundColor: childColor },
                      ]}
                    >
                      <Text style={styles.childTagText} numberOfLines={1}>
                        {childName}
                      </Text>
                    </View>
                  )}
                  {newsletterTitle && (
                    <View style={styles.todoDocument}>
                      <Ionicons
                        name="document-text-outline"
                        size={14}
                        color={colors.text.secondary}
                        accessible={false}
                      />
                      <Text style={styles.todoDocumentTitle} numberOfLines={1}>
                        {newsletterTitle}
                      </Text>
                    </View>
                  )}
                </View>
              )}
            </View>
            <View style={styles.todayBadge}>
              <Text style={styles.todayText}>{t('home.taskCard.today')}</Text>
            </View>
          </TouchableOpacity>
        </View>
        {showDivider && <View style={styles.divider} />}
        {showDetail && (
          <ConfirmModal
            visible
            onClose={closeDetail}
            icon={<Ionicons name="document-text-outline" size={22} color={colors.primary[500]} />}
            title={item.content}
            description={item.detail ?? undefined}
            extraContent={
              newsletterTitle ? (
                <Text style={styles.todoDocumentTitle}>{newsletterTitle}</Text>
              ) : null
            }
            confirmText={t('common.close')}
            onConfirm={closeDetail}
          />
        )}
      </View>
    );
  }
);

export default TodoItem;
