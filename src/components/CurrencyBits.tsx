import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { placeLabel } from '../logic/currencyView';
import { currencyCodes } from '../logic/region';
import { parseNum } from '../logic/money';
import { useCurrencies } from '../store/hooks';
import { useStore } from '../store/useStore';
import { colors } from '../theme';
import { Chip, ChipRow, Field, styles } from './ui';
import { Pulse3 } from './Motion';

// Countries people most often keep money in while living abroad
const HOME_CHOICES = ['INR', 'PKR', 'BDT', 'LKR', 'NPR', 'PHP', 'EGP', 'NGN', 'KES', 'IDR'];

/** Setup & Settings: "Do you also keep money in another country?" and which currency. */
export function HomeCurrencyPicker() {
  const { two, main, home, settings } = useCurrencies();
  const updateSettings = useStore((s) => s.updateSettings);
  const [on, setOn] = useState(two);
  const [more, setMore] = useState(false);
  const codes = currencyCodes(HOME_CHOICES).filter((c) => c !== main);
  const shown = more ? codes : codes.filter((c, i) => i < 6 || c === home);
  const [rate, setRate] = useState(settings.fxHome ? String(settings.fxHome) : '');
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.itemTitle}>Do you also keep money in another country?</Text>
      <ChipRow>
        <Chip label="No – everything is here" selected={!on} onPress={() => { setOn(false); updateSettings({ homeCurrency: undefined, viewCurrency: undefined }); }} />
        <Chip label="Yes – money back home" selected={on} onPress={() => setOn(true)} />
      </ChipRow>
      {on ? (
        <>
          <Text style={styles.label}>Home country currency</Text>
          <ChipRow>
            {shown.map((c) => (
              <Chip key={c} label={c} selected={home === c} onPress={() => updateSettings({ homeCurrency: c, viewCurrency: undefined, ...(!home && settings.onboarded && !settings.tourPending ? { tourPending: 'currency' as const } : {}) })} />
            ))}
            <Chip label={more ? 'Fewer' : 'More…'} icon={more ? 'chevron-up' : 'chevron-down'} onPress={() => setMore(!more)} />
          </ChipRow>
          {home ? (
            <>
              <Text style={styles.hint}>Each account, bill, policy and goal then asks “{placeLabel(main)} or {placeLabel(home)}”. Your {main} and {home} money are shown separately and never added together.</Text>
              <Field
                label={`Rough rate for the combined total (optional): 1 ${main} = ? ${home}`}
                value={rate}
                onChangeText={(v) => { setRate(v); updateSettings({ fxHome: parseNum(v) || undefined }); }}
                keyboardType="decimal-pad"
                placeholder="e.g. 22.6"
              />
            </>
          ) : (
            <Text style={styles.hint}>Pick the currency of your home country.</Text>
          )}
        </>
      ) : null}
    </View>
  );
}

/** Shows which currency the screen is in and switches between main and home (two-currency users only). */
export function CurrencySwitch({ counts, blink = 0 }: { counts?: Record<string, number>; blink?: number } = {}) {
  const { two, main, home, view, setView } = useCurrencies();
  if (!two) return null;
  const badge = (c: string) => <View style={{ minWidth: 20, height: 20, borderRadius: 10, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 }}><Text style={{ color: '#fff', fontSize: 11, fontWeight: '900' }}>{counts![c]}</Text></View>;
  return (
    <View style={{ flexDirection: 'row', backgroundColor: colors.card, borderRadius: 14, padding: 4, borderWidth: 1, borderColor: colors.border }}>
      {[main, home!].map((c) => (
        <Pressable
          key={c}
          accessibilityRole="button"
          accessibilityState={{ selected: view === c }}
          onPress={() => setView(c)}
          accessibilityLabel={`${placeLabel(c)} ${c}${counts?.[c] ? `, ${counts[c]} to do` : ''}`}
          style={{ flex: 1, paddingVertical: 8, borderRadius: 10, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, backgroundColor: view === c ? colors.primary : 'transparent' }}
        >
          <Text style={{ color: view === c ? '#fff' : colors.text, fontWeight: '800', fontSize: 13 }}>{placeLabel(c)} · {c}</Text>
          {counts?.[c] ? (view === c ? badge(c) : <Pulse3 run={blink}>{badge(c)}</Pulse3>) : null}
        </Pressable>
      ))}
    </View>
  );
}

/** Account / bill / policy / goal forms: which currency this item is in (two-currency users only). */
export function CurrencyPick({ value, onChange, label = 'Where is this?' }: { value: string; onChange: (code: string) => void; label?: string }) {
  const { two, main, home } = useCurrencies();
  if (!two) return null;
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.label}>{label}</Text>
      <ChipRow>
        {[main, home!].map((c) => (
          <Chip key={c} label={`${placeLabel(c)} · ${c}`} selected={value === c} onPress={() => onChange(c)} />
        ))}
      </ChipRow>
    </View>
  );
}
