import { StyleSheet } from 'react-native';
import colors from '../../constants/colors';
import fonts from '../../constants/fonts';

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.text.white,
    borderRadius: 20,
    paddingVertical: 16,
    shadowColor: colors.gray[100],
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 4,
    elevation: 3,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 17,
    gap: 13,
  },
  dateBadge: {
    flexShrink: 0,
    minWidth: 50,
    minHeight: 50,
    borderRadius: 10,
    backgroundColor: colors.primary[400],
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    paddingVertical: 4,
    gap: 2,
  },
  dateMonth: {
    fontSize: 12,
    fontFamily: fonts.regular,
    color: colors.text.white,
    lineHeight: 14,
  },
  dateDay: {
    fontSize: 20,
    fontFamily: fonts.semiBold,
    color: colors.text.white,
    lineHeight: 22,
  },
  summaryTexts: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  summaryTitle: {
    fontSize: 16,
    fontFamily: fonts.semiBold,
    color: colors.text.primary,
  },
  summaryDesc: {
    fontSize: 14,
    fontFamily: fonts.medium,
    color: colors.text.secondary,
  },
  childCircles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    maxWidth: '30%',
  },
  childCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: colors.text.white,
  },
  childCircleOverlap: {
    marginLeft: -8,
  },
  switch: {
    transform: [{ scaleX: 0.85 }, { scaleY: 0.85 }],
  },
  divider: {
    height: 1,
    backgroundColor: colors.gray[100],
    marginVertical: 12,
    marginHorizontal: 17,
  },
  todoRowLayout: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 18,
  },
  todoRow: {
    paddingHorizontal: 17,
  },
  checkbox: {
    flexShrink: 0,
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.gray[300],
    backgroundColor: colors.text.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: colors.primary[400],
    borderColor: colors.primary[400],
  },
  checkMark: {
    fontSize: 12,
    color: colors.text.white,
    lineHeight: 14,
  },
  todoDetails: {
    flex: 1,
    minWidth: 0,
  },
  todoContent: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  todoTitle: {
    fontSize: 16,
    fontFamily: fonts.semiBold,
    color: colors.text.primary,
  },
  todoTitleDone: {
    textDecorationLine: 'line-through',
    color: colors.gray[300],
  },
  todoMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  childTag: {
    maxWidth: '100%',
    paddingHorizontal: 8,
    paddingVertical: 3,
    minHeight: 20,
    borderRadius: 100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  childTagWithDocument: {
    maxWidth: '60%',
  },
  childTagText: {
    fontSize: 12,
    fontFamily: fonts.semiBold,
    color: colors.text.white,
  },
  todoDocument: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  todoDocumentTitle: {
    flexShrink: 1,
    minWidth: 0,
    fontSize: 14,
    fontFamily: fonts.medium,
    color: colors.text.secondary,
  },
  todayBadge: {
    maxWidth: '35%',
    flexShrink: 0,
    minWidth: 42,
    minHeight: 22,
    borderRadius: 100,
    backgroundColor: colors.primary[400],
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  todayText: {
    textAlign: 'center',
    fontSize: 12,
    fontFamily: fonts.semiBold,
    color: colors.text.white,
  },
  emptyText: {
    fontSize: 14,
    fontFamily: fonts.medium,
    color: colors.text.secondary,
    textAlign: 'center',
    paddingVertical: 12,
  },
  moreButton: {
    alignItems: 'center',
  },
  moreText: {
    fontSize: 12,
    fontFamily: fonts.semiBold,
    color: colors.text.secondary,
  },
  loadingIndicator: {
    marginVertical: 16,
  },
});

export default styles;
