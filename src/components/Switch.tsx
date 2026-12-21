import { Switch as RNSwitch, type SwitchProps } from 'react-native';
import { colors, isDark } from '../theme';

// The phone's default off track is almost white on our white cards in light theme: use a visible grey.
const OFF = isDark ? undefined : '#AEB7BF';

/** The app's on/off switch: teal when on, grey track when off. */
export function Switch(props: SwitchProps) {
  return <RNSwitch trackColor={{ false: OFF, true: colors.primary }} ios_backgroundColor={OFF} {...props} />;
}
