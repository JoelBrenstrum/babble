import type { FeedDueText, StatusText } from '@babble/domain';
import { AlarmClock, Moon } from 'lucide-react-native';
import type { Notice } from '@/components/notice-chips';
import { PlusBadge } from '@/components/plus';

export function feedNotice({ text, short, overdue }: FeedDueText): Notice {
  return { key: 'feed', tone: overdue ? 'caution' : 'feed', icon: AlarmClock, short, text };
}

export function sleepNotice({ text, short }: StatusText, plus: boolean): Notice {
  return { key: 'sleep', tone: 'sleep', icon: Moon, short, text, badge: plus && <PlusBadge /> };
}
