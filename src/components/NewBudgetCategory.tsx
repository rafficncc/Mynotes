import { useState } from 'react';
import { Modal, ScrollView, Text, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { parseNum } from '../logic/money';
import type { CategoryKind } from '../logic/types';
import { useCurrencies } from '../store/hooks';
import { useStore } from '../store/useStore';
import { colors } from '../theme';
import { Pressable } from './Tap';
import { Button, Chip, ChipRow, Field, Icon, Row } from './ui';

/** Icons offered for a category: one per common kind of spend or income, with a short name. */
export const CATEGORY_ICONS: { icon: string; label: string }[] = [
  { icon: 'cart-outline', label: 'Groceries' },
  { icon: 'home-outline', label: 'Rent' },
  { icon: 'flash-outline', label: 'Utilities' },
  { icon: 'water-outline', label: 'Water' },
  { icon: 'wifi-outline', label: 'Internet' },
  { icon: 'phone-portrait-outline', label: 'Mobile' },
  { icon: 'calendar-number-outline', label: 'EMIs' },
  { icon: 'card-outline', label: 'Card bill' },
  { icon: 'library-outline', label: 'Govt & fees' },
  { icon: 'shield-checkmark-outline', label: 'Insurance' },
  { icon: 'car-outline', label: 'Car & fuel' },
  { icon: 'bus-outline', label: 'Transport' },
  { icon: 'airplane-outline', label: 'Travel' },
  { icon: 'restaurant-outline', label: 'Dining' },
  { icon: 'fast-food-outline', label: 'Delivery' },
  { icon: 'cafe-outline', label: 'Coffee' },
  { icon: 'medkit-outline', label: 'Medical' },
  { icon: 'fitness-outline', label: 'Fitness' },
  { icon: 'school-outline', label: 'School' },
  { icon: 'book-outline', label: 'Books' },
  { icon: 'happy-outline', label: 'Kids' },
  { icon: 'easel-outline', label: 'Tuition' },
  { icon: 'football-outline', label: 'Sports class' },
  { icon: 'musical-notes-outline', label: 'Music class' },
  { icon: 'color-palette-outline', label: 'Art class' },
  { icon: 'people-outline', label: 'Family' },
  { icon: 'paw-outline', label: 'Pets' },
  { icon: 'bag-handle-outline', label: 'Shopping' },
  { icon: 'shirt-outline', label: 'Clothes' },
  { icon: 'diamond-outline', label: 'Gold' },
  { icon: 'cut-outline', label: 'Salon' },
  { icon: 'film-outline', label: 'Movies' },
  { icon: 'game-controller-outline', label: 'Games' },
  { icon: 'repeat-outline', label: 'Apps & subs' },
  { icon: 'gift-outline', label: 'Gifts' },
  { icon: 'moon-outline', label: 'Ramadan' },
  { icon: 'heart-outline', label: 'Charity' },
  { icon: 'construct-outline', label: 'Repairs' },
  { icon: 'paper-plane-outline', label: 'Sent home' },
  { icon: 'trending-up-outline', label: 'Investing' },
  { icon: 'cash-outline', label: 'Cash' },
  { icon: 'briefcase-outline', label: 'Salary' },
  { icon: 'storefront-outline', label: 'Business' },
  { icon: 'stats-chart-outline', label: 'Dividends' },
  { icon: 'pricetag-outline', label: 'Other' },
];
export const CATEGORY_COLORS = ['#2E7D32', '#1565C0', '#6A1B9A', '#C62828', '#EF6C00', '#00838F', '#AD1457', '#5D4037', '#F9A825', '#455A64'];

/** Bottom sheet that creates a spending category and its monthly limit in one go. */
export function NewBudgetCategory({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const cx = useCurrencies();
  const { categories, addCategory, setBudget } = useStore();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CategoryKind>('want');
  const [icon, setIcon] = useState('pricetag-outline');
  const [color, setColor] = useState(CATEGORY_COLORS[2]);
  const [limit, setLimit] = useState('');
  const amount = parseNum(limit) || 0;
  const clean = name.trim();

  const close = () => {
    setName('');
    setLimit('');
    onClose();
  };
  const save = () => {
    if (!clean) return;
    // Same name already there: give that category the limit instead of making a twin
    const same = categories.find((c) => c.kind !== 'income' && c.name.toLowerCase() === clean.toLowerCase());
    const id = same?.id ?? addCategory({ name: clean, kind, icon, color });
    if (amount > 0) setBudget({ categoryId: id, monthlyLimit: amount });
    close();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <Pressable noFeedback style={{ flex: 1, backgroundColor: '#0007' }} onPress={close} accessibilityLabel="Close" />
        <View style={{ backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, paddingBottom: 16 + insets.bottom, maxHeight: '88%' }}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
            <Text style={{ color: colors.text, fontSize: 19, fontWeight: '900' }}>New budget category</Text>
            <Row style={{ gap: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 12, backgroundColor: colors.bg }}>
              <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={icon} size={20} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700' }} numberOfLines={1}>
                  {clean || 'Your category'}
                </Text>
                <Text style={{ color: colors.muted, fontSize: 12 }}>
                  Spent {cx.fmt(0, cx.view)}
                  {amount ? ` · limit ${cx.fmt(amount, cx.view)}` : ''}
                </Text>
              </View>
            </Row>
            <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. Pets, School fees" maxLength={40} autoFocus />
            <ChipRow>
              <Chip label="Need" selected={kind === 'need'} onPress={() => setKind('need')} />
              <Chip label="Want" selected={kind === 'want'} onPress={() => setKind('want')} />
            </ChipRow>
            <IconPicker icon={icon} color={color} onPick={setIcon} />
            <Row style={{ flexWrap: 'wrap', gap: 10 }}>
              {CATEGORY_COLORS.map((c) => (
                <Pressable key={c} onPress={() => setColor(c)} accessibilityLabel={`Colour ${c}`} style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c, borderWidth: 3, borderColor: color === c ? colors.text : 'transparent' }} />
              ))}
            </Row>
            <Field label={`Monthly limit (${cx.view})`} value={limit} onChangeText={setLimit} placeholder="0" keyboardType="number-pad" maxLength={12} />
            <Button title="Add to budget" icon="checkmark" onPress={save} disabled={!clean} />
            <Text style={{ color: colors.muted, fontSize: 12, textAlign: 'center' }}>It also appears as a category when you add a transaction.</Text>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Grid of category icons with their names; the picked one takes the category colour. */
export function IconPicker({ icon, color, onPick }: { icon: string; color: string; onPick: (icon: string) => void }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 }}>
      {CATEGORY_ICONS.map(({ icon: i, label }) => (
        <Pressable key={i} onPress={() => onPick(i)} accessibilityRole="button" accessibilityLabel={`${label} icon`} accessibilityState={{ selected: icon === i }} style={{ width: '16.66%', alignItems: 'center', gap: 3 }}>
          <View style={{ padding: 8, borderRadius: 10, backgroundColor: icon === i ? `${color}22` : colors.bg, borderWidth: 1, borderColor: icon === i ? color : 'transparent' }}>
            <Icon name={i} color={icon === i ? color : colors.muted} />
          </View>
          <Text style={{ fontSize: 10, color: icon === i ? color : colors.muted, textAlign: 'center' }} numberOfLines={2}>
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
