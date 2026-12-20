import { useState } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { Pressable } from './Tap';
import { addDays, addMonths, clampedDate, daysInMonth, formatDate, parseDate, toISODate } from '../logic/dates';
import { colors, radius, spacing } from '../theme';
import { Button, Chip, Icon } from './ui';

const WEEK = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** Month-grid calendar. `marks` puts a dot under dates (e.g. days with transactions). */
export function Calendar({
  value,
  onChange,
  marks,
  minDate,
  maxDate,
  range,
}: {
  value?: string;
  onChange: (iso: string) => void;
  marks?: Record<string, string>;
  minDate?: string;
  maxDate?: string;
  /** Tints the days from range[0] to range[1] and marks both ends. */
  range?: [string, string];
}) {
  const initial = value ? parseDate(value) : new Date();
  const [view, setView] = useState({ y: initial.getFullYear(), m: initial.getMonth() });
  const first = new Date(view.y, view.m, 1);
  const total = daysInMonth(view.y, view.m);
  const cells: (number | null)[] = [...Array(first.getDay()).fill(null), ...Array.from({ length: total }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const todayIso = toISODate(new Date());
  // Tap the title to jump: days → months of that year → a page of 12 years
  const [mode, setMode] = useState<'days' | 'months' | 'years'>('days');
  const shift = (n: number) => {
    const d = mode === 'days' ? clampedDate(view.y, view.m + n, 1) : new Date(view.y + n * (mode === 'years' ? 12 : 1), view.m, 1);
    setView({ y: d.getFullYear(), m: d.getMonth() });
  };
  const from = view.y - 4;
  const title = mode === 'days' ? first.toLocaleString('en', { month: 'long', year: 'numeric' }) : mode === 'months' ? `${view.y}` : `${from} – ${from + 11}`;
  const unit = mode === 'days' ? 'month' : mode === 'months' ? 'year' : 'years';
  const pick = (label: string, on: boolean, now: boolean, go: () => void) => (
    <Pressable key={label} style={s.pickCell} onPress={go} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <View style={[s.pick, on && { backgroundColor: colors.primary }, !on && now && s.today]}>
        <Text style={[s.dayText, on && { color: '#fff', fontWeight: '700' }]}>{label}</Text>
      </View>
    </Pressable>
  );
  const sel = value ? parseDate(value) : undefined;
  const thisYear = new Date().getFullYear();

  return (
    <View style={{ gap: spacing.sm }}>
      <View style={s.header}>
        <Pressable onPress={() => shift(-1)} hitSlop={8} accessibilityLabel={`Previous ${unit}`}>
          <Icon name="chevron-back" />
        </Pressable>
        <Pressable onPress={() => setMode(mode === 'days' ? 'months' : mode === 'months' ? 'years' : 'days')} accessibilityRole="button" accessibilityLabel={mode === 'years' ? 'Back to days' : 'Choose month and year'} style={s.titleBtn}>
          <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text }} numberOfLines={1}>{title}</Text>
          <Icon name={mode === 'years' ? 'chevron-up' : 'chevron-down'} size={16} color={colors.primary} />
        </Pressable>
        <Pressable onPress={() => shift(1)} hitSlop={8} accessibilityLabel={`Next ${unit}`}>
          <Icon name="chevron-forward" />
        </Pressable>
      </View>
      {mode === 'months' ? (
        <View style={s.grid}>
          {Array.from({ length: 12 }, (_, m) => pick(new Date(2000, m, 1).toLocaleString('en', { month: 'short' }), sel?.getFullYear() === view.y && sel.getMonth() === m, thisYear === view.y && new Date().getMonth() === m, () => { setView({ y: view.y, m }); setMode('days'); }))}
        </View>
      ) : mode === 'years' ? (
        <View style={s.grid}>
          {Array.from({ length: 12 }, (_, i) => from + i).map((y) => pick(`${y}`, sel?.getFullYear() === y, y === thisYear, () => { setView({ y, m: view.m }); setMode('months'); }))}
        </View>
      ) : (
      // Rows of 7 with flex cells: 7 × 14.28% widths can round past 100% on iPhone and wrap after Friday.
      <View>
        <View style={s.row}>
          {WEEK.map((w, i) => (
            <Text key={i} style={s.week}>{w}</Text>
          ))}
        </View>
        {Array.from({ length: cells.length / 7 }, (_, r) => (
        <View key={r} style={s.row}>
        {cells.slice(r * 7, r * 7 + 7).map((day, j) => {
          const i = r * 7 + j;
          if (!day) return <View key={i} style={s.cell} />;
          const iso = toISODate(new Date(view.y, view.m, day));
          const selected = iso === value || (!!range && (iso === range[0] || iso === range[1]));
          const inRange = !!range && iso > range[0] && iso < range[1];
          const disabled = (!!minDate && iso < minDate) || (!!maxDate && iso > maxDate);
          return (
            <Pressable key={i} style={s.cell} disabled={disabled} onPress={() => onChange(iso)}>
              <View style={[s.day, inRange && { backgroundColor: colors.primarySoft }, selected && { backgroundColor: colors.primary }, !selected && iso === todayIso && s.today]}>
                <Text style={[s.dayText, selected && { color: '#fff', fontWeight: '700' }, disabled && { color: colors.border }]}>{day}</Text>
              </View>
              {marks?.[iso] ? <View style={[s.dot, { backgroundColor: marks[iso] }]} /> : null}
            </Pressable>
          );
        })}
        </View>
        ))}
      </View>
      )}
    </View>
  );
}

/** A form field that opens a calendar. Value is YYYY-MM-DD (or '' when optional and empty). */
export function DateField({
  label,
  value,
  onChange,
  optional,
  quick = true,
  hint,
  trigger,
}: {
  label: string;
  value: string;
  onChange: (iso: string) => void;
  optional?: boolean;
  quick?: boolean;
  hint?: string;
  /** Draw your own button instead of the boxed field; call `open` to show the calendar. */
  trigger?: (open: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const today = toISODate(new Date());
  const yesterday = toISODate(addDays(new Date(), -1));
  return (
    <View style={{ gap: 4 }}>
      {label && !trigger ? <Text style={s.label}>{label}</Text> : null}
      {trigger ? trigger(() => setOpen(true)) : (
      <Pressable style={s.field} onPress={() => setOpen(true)} accessibilityRole="button">
        <Icon name="calendar-outline" color={colors.primary} />
        <Text style={[s.value, !value && { color: colors.muted }]}>{value ? formatDate(value) : 'Pick a date'}</Text>
        {optional && value ? (
          <Pressable onPress={() => onChange('')} hitSlop={8} accessibilityLabel="Clear date">
            <Icon name="close-circle" color={colors.muted} size={18} />
          </Pressable>
        ) : null}
      </Pressable>
      )}
      {hint ? <Text style={s.hint}>{hint}</Text> : null}
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable noFeedback style={s.backdrop} onPress={() => setOpen(false)}>
          <Pressable noFeedback style={s.sheet} onPress={() => undefined}>
            <Text style={s.title}>{label || 'Choose date'}</Text>
            {quick ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {[['Today', today], ['Yesterday', yesterday]].map(([l, v]) => (
                  <Pressable key={l} style={[s.quick, value === v && { backgroundColor: colors.primary, borderColor: colors.primary }]} onPress={() => { onChange(v); setOpen(false); }}>
                    <Text style={{ color: value === v ? '#fff' : colors.text, fontWeight: '600' }}>{l}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <Calendar value={value || undefined} onChange={(v) => { onChange(v); setOpen(false); }} />
            <Pressable onPress={() => setOpen(false)} style={{ alignSelf: 'flex-end', padding: 8 }}>
              <Text style={{ color: colors.primary, fontWeight: '700' }}>Close</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

/** "1 Jul – 18 Dec 2026" (years shown on both ends when they differ). */
export function rangeLabel([from, to]: [string, string]) {
  const d = (x: string, year: boolean) => parseDate(x).toLocaleDateString('en', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
  return `${d(from, from.slice(0, 4) !== to.slice(0, 4))} – ${d(to, true)}`;
}

/** Bottom sheet to choose From and To dates, with quick ranges. `first` is the earliest date "All" goes back to. Mount it only while open. */
export function DateRangeSheet({ value, first, onClose, onApply }: { value?: [string, string]; first: string; onClose: () => void; onApply: (r: [string, string]) => void }) {
  const today = toISODate(new Date());
  const now = new Date();
  const monthsBack = (n: number) => toISODate(addMonths(now, -(n - 1), 1));
  const QUICK: [string, string][] = [
    ['This month', monthsBack(1)],
    ['Last 3 months', monthsBack(3)],
    ['Last 6 months', monthsBack(6)],
    ['This year', `${now.getFullYear()}-01-01`],
    ['Last 12 months', monthsBack(12)],
    ['All', first < today ? first : today],
  ];
  const [r, setR] = useState<[string, string]>(value ?? [monthsBack(3), today]);
  const [end, setEnd] = useState<0 | 1>(0);
  // Picking a From after To (or a To before From) moves the other end too.
  const pick = (iso: string) => setR(end === 0 ? [iso, iso > r[1] ? iso : r[1]] : [iso < r[0] ? iso : r[0], iso]);
  const days = Math.round((parseDate(r[1]).getTime() - parseDate(r[0]).getTime()) / 86400000) + 1;
  const box = (i: 0 | 1, label: string) => (
    <Pressable style={[s.field, { flex: 1, paddingVertical: 8 }, end === i && { borderColor: colors.primary, backgroundColor: colors.primarySoft }]} onPress={() => setEnd(i)} accessibilityRole="button" accessibilityState={{ selected: end === i }}>
      <View>
        <Text style={s.hint}>{label}</Text>
        <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text }}>{formatDate(r[i])}</Text>
      </View>
    </Pressable>
  );
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable noFeedback style={[s.backdrop, { justifyContent: 'flex-end', padding: 0 }]} onPress={onClose}>
        <Pressable noFeedback style={[s.sheet, { maxWidth: 760, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }]} onPress={() => undefined}>
          <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>Show entries for</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {QUICK.map(([l, from]) => (
              <Chip key={l} label={l} selected={r[0] === from && r[1] === today} onPress={() => setR([from, today])} />
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {box(0, 'From')}
            {box(1, 'To')}
          </View>
          {/* key: jump the calendar to the end being changed */}
          <Calendar key={end} value={r[end]} range={r} maxDate={today} onChange={pick} />
          <Button title={`Show ${rangeLabel(r)} · ${days} day${days === 1 ? '' : 's'}`} icon="calendar-outline" onPress={() => onApply(r)} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 16, fontWeight: '700', color: colors.text, flex: 1, textAlign: 'center' },
  titleBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 6, borderRadius: 999, backgroundColor: colors.primarySoft },
  pickCell: { width: `${100 / 3}%`, alignItems: 'center', paddingVertical: 6 },
  pick: { width: '86%', height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  row: { flexDirection: 'row' },
  week: { flex: 1, textAlign: 'center', fontSize: 12, color: colors.muted, paddingVertical: 4 },
  cell: { flex: 1, alignItems: 'center', paddingVertical: 2, minHeight: 42 },
  day: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  today: { borderWidth: 1, borderColor: colors.primary },
  dayText: { fontSize: 14, color: colors.text },
  dot: { width: 5, height: 5, borderRadius: 3, marginTop: 1 },
  label: { fontSize: 13, fontWeight: '600', color: colors.muted },
  hint: { fontSize: 12, color: colors.muted },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  value: { flex: 1, fontSize: 16, color: colors.text },
  backdrop: { flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: 16 },
  sheet: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md, maxWidth: 420, width: '100%', alignSelf: 'center' },
  quick: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.border },
});
