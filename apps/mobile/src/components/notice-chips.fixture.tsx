import { AlarmClock, Moon } from 'lucide-react-native';
import { NoticeChips, type Notice } from './notice-chips';

const notices: Notice[] = [
  {
    key: 'feed',
    tone: 'feed',
    icon: AlarmClock,
    short: 'Feed in 42m · L',
    text: 'Next feed due in 42m · around 3:02 pm · Left side next',
  },
  {
    key: 'sleep',
    tone: 'sleep',
    icon: Moon,
    short: 'Settle in 23m',
    text: 'Wake window 1h 15m–1h 45m · start settling in 23m · around 2:15 pm',
  },
];
const overdue: Notice = {
  key: 'feed',
  tone: 'caution',
  icon: AlarmClock,
  short: 'Feed 10m overdue · L',
  text: 'Overdue 10m · was due 3:02 pm · Left side next',
};

export default {
  Notices: <NoticeChips notices={notices} />,
  Overdue: <NoticeChips notices={[overdue, notices[1]!]} />,
};
