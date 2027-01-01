import { ChevronDown, type LucideIcon } from 'lucide-react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, LayoutAnimation, Pressable, Text, View } from 'react-native';
import { useReduceMotion } from '@/lib/reduce-motion';
import { useTokenColor } from '@/lib/theme';

export type NoticeTone = 'feed' | 'sleep' | 'caution';

export interface Notice {
  key: string;
  tone: NoticeTone;
  icon: LucideIcon;
  short: string;
  text: string;
  badge?: ReactNode;
}

const TONE = {
  feed: { background: 'bg-feed-right-soft', text: 'text-on-feed-right', token: '--on-feed-right' },
  sleep: { background: 'bg-sleep-soft', text: 'text-on-sleep', token: '--on-sleep' },
  caution: { background: 'border border-caution bg-caution-soft', text: 'text-on-caution', token: '--on-caution' },
} as const;

const STAGGER_MS = 70;
const EXPAND_MS = 250;

export function NoticeChips({ notices }: { notices: readonly Notice[] }) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const reduceMotion = useReduceMotion();
  const open = notices.find((notice) => notice.key === openKey);

  function toggle(key: string) {
    if (reduceMotion === false) {
      LayoutAnimation.configureNext(LayoutAnimation.create(EXPAND_MS, 'easeInEaseOut', 'opacity'));
    }
    setOpenKey(key === openKey ? null : key);
  }

  if (notices.length === 0) return null;
  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap gap-2">
        {notices.map((notice, index) => (
          <PopIn key={notice.key} delay={index * STAGGER_MS} reduceMotion={reduceMotion}>
            <NoticeChip notice={notice} open={notice === open} onPress={() => toggle(notice.key)} />
          </PopIn>
        ))}
      </View>
      {open && (
        <View
          key={open.key}
          className={`flex-row items-center gap-3 rounded-card px-4 py-3 ${TONE[open.tone].background}`}
        >
          <Text className={`flex-1 font-semibold text-body ${TONE[open.tone].text}`}>{open.text}</Text>
          {open.badge}
        </View>
      )}
    </View>
  );
}

function PopIn({
  delay,
  reduceMotion,
  children,
}: {
  delay: number;
  reduceMotion: boolean | null;
  children: ReactNode;
}) {
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduceMotion === null) return;
    if (reduceMotion) return progress.setValue(1);
    const spring = Animated.spring(progress, { toValue: 1, delay, friction: 7, tension: 120, useNativeDriver: true });
    spring.start();
    return () => spring.stop();
  }, [delay, reduceMotion, progress]);

  return (
    <Animated.View
      style={{
        opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }),
        transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }],
      }}
    >
      {children}
    </Animated.View>
  );
}

function NoticeChip({ notice, open, onPress }: { notice: Notice; open: boolean; onPress: () => void }) {
  const { icon: Icon, short } = notice;
  const tone = TONE[notice.tone];
  const color = useTokenColor(tone.token);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      hitSlop={4}
      onPress={onPress}
      className={`h-9 flex-row items-center gap-1.5 rounded-chip px-3 active:opacity-70 ${tone.background}`}
    >
      <Icon color={color} size={16} strokeWidth={2.75} />
      <Text className={`font-semibold text-label ${tone.text}`}>{short}</Text>
      <View className={open ? 'rotate-180' : ''}>
        <ChevronDown color={color} size={14} strokeWidth={3} />
      </View>
    </Pressable>
  );
}
