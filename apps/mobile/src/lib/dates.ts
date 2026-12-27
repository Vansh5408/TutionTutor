export interface UtcDayOption {
  date: string; // YYYY-MM-DD (UTC)
  dayLabel: string;
  dateLabel: string;
}

export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function getNext7UtcDays(): UtcDayOption[] {
  const days: UtcDayOption[] = [];
  const now = new Date();
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + i),
    );
    const iso = d.toISOString().slice(0, 10);
    const dayName = DAY_NAMES[d.getUTCDay()] ?? 'Day';
    const monthNames = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    const month = monthNames[d.getUTCMonth()] ?? '';
    const dateNum = d.getUTCDate();
    days.push({
      date: iso,
      dayLabel: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : dayName,
      dateLabel: `${month} ${dateNum}`,
    });
  }
  return days;
}

export function formatSlotTime(iso: string, utcLabel?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return utcLabel ?? iso;
  const local = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return utcLabel ? `${local} (${utcLabel})` : local;
}

export function formatBookingDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function minutesToTimeLabel(minute: number): string {
  const hh = String(Math.floor(minute / 60)).padStart(2, '0');
  const mm = String(minute % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}
