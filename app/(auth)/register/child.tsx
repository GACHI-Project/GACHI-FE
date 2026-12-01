import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { ChildCard } from '../../../src/components/child/ChildCard';
import { PrimaryButton } from '../../../src/components/common/Button';
import StepHeader from '../../../src/components/common/StepHeader';
import colors from '../../../src/constants/colors';
import { useRegisterStore } from '../../../src/store/registerStore';
import styles from '../../../src/styles/register/child';
import type { ChildInfo } from '../../../src/types/child';
import { createChild, toChildPayload } from '../../../src/utils/child';
import { isChildComplete } from '../../../src/validation/child';

const RegisterChildScreen = () => {
  const { t } = useTranslation();
  const [children, setChildren] = useState<ChildInfo[]>(() => [createChild('1')]);
  const setStoreChildren = useRegisterStore((s) => s.setChildren);
  const orderLabels = t('auth.register.child.order', { returnObjects: true }) as string[];

  const updateChild = (id: string, updates: Partial<ChildInfo>) => {
    setChildren((prev) => prev.map((c) => (c.id === id ? { ...c, ...updates } : c)));
  };

  const addChild = () => {
    if (children.length >= 7) return;
    setChildren((prev) => [...prev, createChild(String(Date.now()))]);
  };

  const removeChild = (id: string) => {
    setChildren((prev) => prev.filter((c) => c.id !== id));
  };

  return (
    <View style={styles.container}>
      <StepHeader currentStep={3} totalStep={4} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.titleSection}>
          <Text style={styles.title}>{t('auth.register.child.title')}</Text>
          <Text style={styles.subtitle}>{t('auth.register.child.subtitle')}</Text>
        </View>

        {children.map((child, index) => (
          <ChildCard
            key={child.id}
            child={child}
            title={orderLabels[index]}
            onUpdate={(updates) => updateChild(child.id, updates)}
            onDelete={index > 0 ? () => removeChild(child.id) : undefined}
          />
        ))}

        <View style={styles.banner}>
          <Ionicons
            name="information-circle"
            size={18}
            color={colors.text.primary}
            style={styles.bannerIcon}
          />
          <Text style={styles.bannerText}>{t('auth.register.child.colorHint')}</Text>
        </View>

        {children.length < 7 && (
          <TouchableOpacity style={styles.addButton} onPress={addChild} activeOpacity={0.7}>
            <View style={styles.addIconCircle}>
              <Ionicons name="add" size={12} color={colors.primary[100]} />
            </View>
            <Text style={styles.addButtonText}>{t('auth.register.child.addChild')}</Text>
          </TouchableOpacity>
        )}

        <View style={styles.scrollBottom} />
      </ScrollView>

      <View style={styles.footer}>
        <PrimaryButton
          label={t('common.next')}
          disabled={children.length === 0 || !children.every(isChildComplete)}
          onPress={() => {
            setStoreChildren(children.map(toChildPayload));
            router.push('/(auth)/register/notification');
          }}
        />
      </View>
    </View>
  );
};

export default RegisterChildScreen;
