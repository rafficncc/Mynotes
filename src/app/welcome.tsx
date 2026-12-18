import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ask } from '../components/Dialog';
import { changeLanguage, lang, LANGUAGES, t } from '../i18n';
import { Text, TextInput, View } from 'react-native';
import { Pressable } from '../components/Tap';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PlanPicker } from '../components/PlanPicker';
import { SetupSteps } from '../components/SetupSteps';
import { HomeCurrencyPicker } from '../components/CurrencyBits';
import { Button, Card, Chip, ChipRow, Field, Icon, ProgressBar, Row, Screen, styles } from '../components/ui';
import { GradientBg } from '../components/GradientBg';
import { ICloudWelcomeBack } from '../components/ICloudBackup';
import { CURRENCIES, currencyInfo } from '../logic/region';
import { notificationsSupported, requestReminderPermission } from '../services/notifications';
import { biometricsAvailable, setPin, unlockWithBiometrics } from '../services/appLock';
import { useStore } from '../store/useStore';
import { colors } from '../theme';

// Feature tiles: icon, title, line, tile colour (same family as the Home tiles).
const FEATURES: [string, string, string, string][] = [
  ['shield-checkmark', 'Money Vault', 'Everything your family needs if something happens to you', '#6E48C2'],
  ['umbrella', 'Emergency fund', 'Kept apart and untouched, with a clear target', '#14918B'],
  ['card', 'Smart card picker', 'Which card to swipe for the most interest-free days', '#2F6FC4'],
  ['bulb', 'Savings coach', 'Finds money leaks and shows what you can save', '#B9860F'],
  ['trending-down', 'Debt-free journey', 'Clear debts step by step with the snowball plan', '#C9671C'],
  ['notifications', 'Never miss a due date', 'Bills, EMIs, card dues and passport or visa expiry', '#C2414F'],
];

const STEPS = ['welcome', 'name', 'lock', 'currency', 'accounts', 'notify', 'premium'] as const;
type Step = (typeof STEPS)[number];

/** Required first-time setup: language, name, currency, accounts (optional), reminders, then Premium (optional). */
export default function Welcome() {
  const store = useStore();
  const [step, setStep] = useState<Step>('welcome');
  const [first, setFirst] = useState(store.settings.firstName ?? '');
  const [last, setLast] = useState(store.settings.lastName ?? '');
  const [query, setQuery] = useState('');
  const [addingAccounts, setAddingAccounts] = useState(false);
  const [, rerender] = useState(0);
  const index = STEPS.indexOf(step);
  const go = (to: Step) => setStep(to);
  const next = () => (index < STEPS.length - 1 ? go(STEPS[index + 1]) : finish());
  const back = () => index > 0 && go(STEPS[index - 1]);
  const cur = currencyInfo(store.settings.currencyCode);
  const currencies = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = CURRENCIES.filter((c) => !q || c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q));
    return q ? list.slice(0, 24) : list.slice(0, 12);
  }, [query]);

  // Demo: first ask where they live (and about money back home), so the sample family matches them
  const [demoAsk, setDemoAsk] = useState(false);
  const demo = () => {
    store.startDemo();
    router.replace('/');
  };
  const home = store.settings.homeCurrency && store.settings.homeCurrency !== store.settings.currencyCode ? store.settings.homeCurrency : undefined;
  const currencyChips = (
    <>
      <Text style={{ color: colors.text, fontWeight: '800' }}>Selected: {cur.symbol.trim()} {cur.name} ({cur.code})</Text>
      <TextInput value={query} onChangeText={setQuery} accessibilityLabel="Search currency or country" placeholder="Search currency or country" placeholderTextColor={colors.muted} style={styles.input} />
      <ChipRow>
        {currencies.map((c) => (
          <Chip
            key={c.code}
            label={c.symbol.trim() === c.code ? c.code : `${c.symbol.trim()} ${c.code}`}
            selected={store.settings.currencyCode === c.code}
            onPress={() => store.updateSettings({ currencyCode: c.code, currency: c.symbol, locale: c.locale })}
          />
        ))}
      </ChipRow>
      <HomeCurrencyPicker />
    </>
  );
  const saveName = () => {
    if (!first.trim()) return ask('What’s your first name?', 'We use it to greet you. It stays on this phone.');
    store.updateSettings({ firstName: first.trim(), lastName: last.trim() || undefined });
    // The "Me" family member takes the first name, so Home and reports greet you by name.
    if (store.members.some((m) => m.id === 'me')) store.updateMember('me', { name: first.trim() });
    next();
  };
  const enableReminders = async () => {
    if (notificationsSupported && !(await requestReminderPermission())) {
      ask('Notifications are blocked', 'You can allow them later in your phone settings, then turn reminders on in FamilyFin Settings.');
      store.updateSettings({ notificationsEnabled: false });
    } else store.updateSettings({ notificationsEnabled: true });
    next();
  };
  function finish() {
    store.updateSettings({ onboarded: true, tourPending: true });
    router.replace('/');
  }

  const title = (icon: string, text: string, sub: string) => (
    <View style={{ gap: 6 }}>
      <View style={{ width: 52, height: 52, borderRadius: 16, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
        <GradientBg id={`wz${icon}`} />
        <Icon name={icon} size={26} color="#FFD978" />
      </View>
      <Text style={{ color: colors.text, fontSize: 24, fontWeight: '900' }}>{text}</Text>
      <Text style={styles.itemSub}>{sub}</Text>
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <Screen>
        <ICloudWelcomeBack>
        {demoAsk ? (
          <>
            <Pressable onPress={() => setDemoAsk(false)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('Back')}>
              <Icon name="chevron-back" size={22} color={colors.text} />
            </Pressable>
            <Card style={{ gap: 12 }}>
              {title('play', 'Show the demo for…', 'Where you live sets the main currency: salary and daily spending.')}
              {currencyChips}
              <View style={{ backgroundColor: colors.infoSoft, borderRadius: 12, padding: 12 }}>
                <Text style={{ color: colors.text, fontSize: 13, lineHeight: 19 }}>
                  <Text style={{ fontWeight: '800' }}>Your demo: </Text>
                  {home
                    ? `a family living with ${cur.code}, with savings, SIPs, a home loan and insurance in ${home}, sending money home every month.`
                    : `a sample family whose salary, spending, loans and savings are all in ${cur.code}.`}
                </Text>
              </View>
              <Button title="Show demo" icon="play" onPress={demo} />
              <Text style={[styles.hint, { textAlign: 'center' }]}>Your answers are kept when you start for real.</Text>
            </Card>
          </>
        ) : null}
        {demoAsk ? null : step !== 'welcome' ? (
          <Row>
            <Pressable onPress={back} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('Back')}>
              <Icon name="chevron-back" size={22} color={colors.text} />
            </Pressable>
            <View style={{ flex: 1 }}><ProgressBar value={index / (STEPS.length - 1)} plain /></View>
            <Text style={styles.hint}>{index} / {STEPS.length - 1}</Text>
          </Row>
        ) : null}

        {step === 'welcome' && !demoAsk ? (
          <>
            <Text style={styles.label}>Choose your language</Text>
            <ChipRow>
              {LANGUAGES.filter((l) => l.key !== 'auto').map((l) => (
                <Chip
                  key={l.key}
                  label={l.label}
                  selected={lang === l.key}
                  onPress={() => {
                    if (changeLanguage(l.key)) ask(t('Close and reopen FamilyFin to apply.'));
                    rerender((n) => n + 1);
                  }}
                />
              ))}
            </ChipRow>
        {/* Hero, in the app's gradient */}
        <View style={{ borderRadius: 24, overflow: 'hidden' }}>
          <GradientBg id="welcomebg" />
          <View pointerEvents="none" style={{ position: 'absolute', width: 240, height: 240, borderRadius: 120, backgroundColor: '#ffffff10', top: -90, right: -80 }} />
          <View pointerEvents="none" style={{ position: 'absolute', width: 150, height: 150, borderRadius: 75, backgroundColor: '#ffffff0a', bottom: -60, left: -50 }} />
          <View style={{ padding: 22, gap: 10 }}>
            <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: '#ffffff26', alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="home" size={34} color="#FFD978" />
            </View>
            <Text style={{ color: '#fff', fontSize: 32, fontWeight: '900', letterSpacing: -0.5 }}>FamilyFin</Text>
            <Text style={{ color: '#ffffffd9', fontSize: 15, lineHeight: 21 }}>The money coach for every family. Track, understand and grow your family’s money.</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
              {['No bank login', 'No SMS reading', 'Data stays on your phone'].map((x) => (
                <View key={x} style={{ backgroundColor: '#ffffff1f', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
                  <Text style={{ color: '#7EE3B5', fontSize: 11, fontWeight: '800' }}>✓ {x}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {FEATURES.map(([icon, title, text, c]) => (
            <View key={title} style={{ flexBasis: '47%', flexGrow: 1, backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 6 }}>
              <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: c, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={icon} size={18} color="#fff" />
              </View>
              <Text style={{ color: colors.text, fontSize: 14, fontWeight: '800' }}>{title}</Text>
              <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 16 }}>{text}</Text>
            </View>
          ))}
        </View>

            <Button title="Get started" icon="arrow-forward" onPress={next} />
            <Button title={t('Explore with demo data')} variant="secondary" icon="play-outline" onPress={() => setDemoAsk(true)} />
            <Text style={[styles.hint, { textAlign: 'center' }]}>Used FamilyFin before? Finish setup, then restore your backup from More → Backup.</Text>
          </>
        ) : null}

        {step === 'name' ? (
          <Card style={{ gap: 12 }}>
            {title('person', 'What should we call you?', 'Your name stays on this phone.')}
            <Field label="First name" value={first} onChangeText={setFirst} placeholder="e.g. Rafeeq" autoCapitalize="words" autoFocus />
            <Field label="Last name (optional)" value={last} onChangeText={setLast} placeholder="e.g. Khan" autoCapitalize="words" />
            <Button title={t('Next')} icon="arrow-forward" onPress={saveName} />
          </Card>
        ) : null}

        {step === 'lock' ? <LockStep onDone={next} /> : null}

        {step === 'currency' ? (
          <Card style={{ gap: 12 }}>
            {title('cash', 'Which currency do you earn and spend in?', 'Your everyday money: salary, spending and budgets. You can change it later in Settings.')}
            {currencyChips}
            <Button title={t('Next')} icon="arrow-forward" onPress={next} />
          </Card>
        ) : null}

        {step === 'accounts' ? (
          addingAccounts ? (
            <SetupSteps onDone={next} />
          ) : (
            <Card style={{ gap: 12 }}>
              {title('wallet', 'Add your accounts?', 'Your bank, salary day, cash, credit cards and rent. Takes about a minute and makes every screen useful from day one.')}
              <Button title="Add my accounts" icon="add" onPress={() => setAddingAccounts(true)} />
              <Button title="Skip for now" variant="secondary" onPress={next} />
              <Text style={styles.hint}>You can add accounts any time from More → Accounts.</Text>
            </Card>
          )
        ) : null}

        {step === 'notify' ? (
          <Card style={{ gap: 12 }}>
            {title('notifications', 'Never miss a payment', 'Get a reminder before bills, EMIs and card dues, and before your passport or visa expires.')}
            <Button title="Enable reminders" icon="notifications-outline" onPress={enableReminders} />
            <Button title="Not now" variant="secondary" onPress={() => { store.updateSettings({ notificationsEnabled: false }); next(); }} />
          </Card>
        ) : null}

        {step === 'premium' ? (
          <>
            <View style={{ borderRadius: 24, overflow: 'hidden' }}>
              <GradientBg id="wzprem" colors={['#141A4A', '#3B2275', '#7A5A12']} />
              <View style={{ padding: 18, gap: 6, alignItems: 'center' }}>
                <View style={{ width: 60, height: 60, borderRadius: 30, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
                  <GradientBg id="wzdiamond" colors={['#FFE7A0', '#F5B841', '#D98E04']} />
                  <Icon name="diamond" size={28} color="#5A3E00" />
                </View>
                <Text style={{ color: '#fff', fontSize: 22, fontWeight: '900', textAlign: 'center' }}>Unlock FamilyFin Premium</Text>
                <Text style={{ color: '#ffffffcc', fontSize: 13, textAlign: 'center' }}>Unlimited accounts, scans and voice entry · reports and PDFs · Google Drive backup · Money Vault · investments · “Can I afford it?”</Text>
              </View>
            </View>
            <PlanPicker onDone={finish} />
            <Button title="Continue without Premium" variant="secondary" onPress={finish} />
          </>
        ) : null}
        </ICloudWelcomeBack>
      </Screen>
    </SafeAreaView>
  );
}

/** Setup step: protect the app with a PIN, and fingerprint or face if the phone has it. Recommended, not forced. */
function LockStep({ onDone }: { onDone: () => void }) {
  const updateSettings = useStore((s) => s.updateSettings);
  const [pin, setPinText] = useState('');
  const [first, setFirst] = useState<string | null>(null);
  const [bioOk, setBioOk] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    biometricsAvailable().then(setBioOk);
  }, []);

  const submit = async () => {
    if (pin.length < 4) return ask('Choose a 4–6 digit PIN');
    if (first === null) {
      setFirst(pin);
      return setPinText('');
    }
    if (pin !== first) {
      setFirst(null);
      setPinText('');
      return ask('The PINs didn’t match', 'Please choose your PIN again.');
    }
    await setPin(pin);
    updateSettings({ lockEnabled: true, lockAfterMinutes: 1, useBiometrics: false });
    setPinText('');
    setDone(true);
    if (!bioOk) onDone();
  };

  const useBio = async () => {
    if (await unlockWithBiometrics('Use your fingerprint or face for FamilyFin')) updateSettings({ useBiometrics: true });
    onDone();
  };

  return (
    <Card style={{ gap: 12 }}>
      <View style={{ gap: 6 }}>
        <View style={{ width: 52, height: 52, borderRadius: 16, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
          <GradientBg id="wzlock" />
          <Icon name="lock-closed" size={26} color="#FFD978" />
        </View>
        <Text style={{ color: colors.text, fontSize: 24, fontWeight: '900' }}>Protect your money details</Text>
        <Text style={styles.itemSub}>Your accounts, cards and family file are private. Lock FamilyFin with a PIN{bioOk ? ' and your fingerprint or face' : ''}.</Text>
      </View>
      {done ? (
        <>
          <Text style={{ color: colors.success, fontWeight: '800' }}>✓ PIN set. FamilyFin will ask for it when you open the app.</Text>
          <Button title="Also use fingerprint / face" icon="finger-print" onPress={useBio} />
          <Button title="PIN only" variant="secondary" onPress={onDone} />
        </>
      ) : (
        <>
          <Text style={styles.label}>{first === null ? 'Choose a 4–6 digit PIN' : 'Enter the same PIN again'}</Text>
          <TextInput
            value={pin}
            onChangeText={(v) => setPinText(v.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad"
            secureTextEntry
            style={[styles.input, { letterSpacing: 8, fontSize: 22 }]}
            accessibilityLabel="PIN"
          />
          <Button title={first === null ? t('Next') : 'Set PIN'} icon="lock-closed-outline" onPress={submit} />
          <Button title="Later" variant="secondary" onPress={onDone} />
          <Text style={styles.hint}>You can change this any time in More → Security. If you forget the PIN, you can still unlock with fingerprint or face if it’s turned on.</Text>
        </>
      )}
    </Card>
  );
}
