import { X } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTokenColor } from '@/lib/theme';

export function DetailSheet({
  visible,
  title,
  badge,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  badge?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const ink = useTokenColor('--ink');
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel={`Dismiss ${title}`} className="flex-1 bg-scrim/40" onPress={onClose} />
      <SafeAreaView edges={['bottom']} className="max-h-[90%] gap-2.5 rounded-t-sheet bg-raised px-4 pb-4 pt-3">
        <View className="h-1.5 w-10 self-center rounded-full bg-line-strong" />
        <View className="flex-row items-center gap-2 px-1">
          <Text accessibilityRole="header" className="font-bold text-heading text-ink">
            {title}
          </Text>
          {badge}
          <View className="flex-1" />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={onClose}
            className="size-11 items-center justify-center rounded-full bg-surface active:opacity-80"
          >
            <X size={20} color={ink} strokeWidth={2.75} />
          </Pressable>
        </View>
        <ScrollView className="shrink" contentContainerClassName="gap-2.5">
          {children}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

export function DetailSheetLabel({ children }: { children: string }) {
  return (
    <Text accessibilityRole="header" className="px-1 pt-1 font-semibold text-section uppercase text-ink-2">
      {children}
    </Text>
  );
}
