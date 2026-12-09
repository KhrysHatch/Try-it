import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TextInputProps,
  TextProps,
  View,
  ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, MIN_TAP, TextVariant, useFontSize } from '../theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export function AppText({
  variant = 'body',
  style,
  bold,
  color,
  ...rest
}: TextProps & { variant?: TextVariant; bold?: boolean; color?: string }) {
  const size = useFontSize(variant);
  const isHeading = variant === 'title' || variant === 'heading';
  return (
    <Text
      {...rest}
      style={[
        {
          fontSize: size,
          lineHeight: Math.round(size * 1.35),
          color: color ?? colors.text,
          fontWeight: bold || isHeading ? '700' : '400',
        },
        style,
      ]}
    />
  );
}

/** Scrollable page with comfortable padding. */
export function Screen({
  children,
  scroll = true,
  style,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  style?: ViewStyle;
}) {
  if (!scroll) {
    return <View style={[styles.screen, style]}>{children}</View>;
  }
  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.content, style]}>
      {children}
    </ScrollView>
  );
}

export function SafeScreen({ children }: { children: React.ReactNode }) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>{children}</SafeAreaView>
  );
}

export function BigButton({
  label,
  onPress,
  icon,
  variant = 'primary',
  disabled,
  loading,
  style,
}: {
  label: string;
  onPress: () => void;
  icon?: IconName;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
}) {
  const fontSize = useFontSize('body');
  const bg =
    variant === 'primary' ? colors.primary : variant === 'danger' ? colors.danger : colors.card;
  const fg = variant === 'secondary' ? colors.primary : colors.primaryText;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 },
        variant === 'secondary' && { borderWidth: 2, borderColor: colors.primary },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={fontSize + 6} color={fg} style={{ marginRight: 10 }} />}
          <Text style={{ color: fg, fontSize, fontWeight: '700', flexShrink: 1 }}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

export function Card({
  children,
  onPress,
  style,
  accessibilityLabel,
}: {
  children: React.ReactNode;
  onPress?: () => void;
  style?: ViewStyle;
  accessibilityLabel?: string;
}) {
  const inner = <View style={[styles.card, style]}>{children}</View>;
  if (!onPress) return inner;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}
    >
      {inner}
    </Pressable>
  );
}

/** A full-width row you tap: icon, label, optional detail, and a chevron. */
export function MenuRow({
  icon,
  label,
  detail,
  onPress,
}: {
  icon: IconName;
  label: string;
  detail?: string;
  onPress: () => void;
}) {
  const size = useFontSize('body');
  return (
    <Card onPress={onPress} accessibilityLabel={label} style={styles.row}>
      <Ionicons name={icon} size={size + 8} color={colors.primary} />
      <View style={{ flex: 1, marginHorizontal: 14 }}>
        <AppText bold>{label}</AppText>
        {detail ? <AppText variant="caption" color={colors.muted}>{detail}</AppText> : null}
      </View>
      <Ionicons name="chevron-forward" size={size + 4} color={colors.muted} />
    </Card>
  );
}

export function Field({ label, style, ...rest }: TextInputProps & { label: string }) {
  const size = useFontSize('body');
  return (
    <View style={{ marginBottom: 18 }}>
      <AppText bold style={{ marginBottom: 6 }}>
        {label}
      </AppText>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        {...rest}
        style={[styles.input, { fontSize: size }, rest.multiline && { minHeight: 130, textAlignVertical: 'top' }, style]}
      />
    </View>
  );
}

/** Large on/off row. The whole row is tappable, not just the tiny switch. */
export function ToggleRow({
  label,
  detail,
  value,
  onChange,
  disabled,
}: {
  label: string;
  detail?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => onChange(!value)}
      style={[styles.card, styles.row, disabled && { opacity: 0.6 }]}
    >
      <View style={{ flex: 1, marginRight: 12 }}>
        <AppText bold>{label}</AppText>
        {detail ? <AppText variant="caption" color={colors.muted}>{detail}</AppText> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ true: colors.primary, false: colors.border }}
        style={{ transform: [{ scale: 1.3 }] }}
      />
    </Pressable>
  );
}

/** Row of large pill buttons where exactly one is selected. */
export function Choice<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: { label: string; value: T }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={styles.choiceWrap}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={() => onChange(o.value)}
            style={[styles.choice, selected && { backgroundColor: colors.primary, borderColor: colors.primary }]}
          >
            <AppText bold color={selected ? colors.primaryText : colors.primary}>
              {o.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <AppText variant="heading" style={{ marginTop: 22, marginBottom: 10 }}>
      {children}
    </AppText>
  );
}

export function EmptyState({ text }: { text: string }) {
  return (
    <Card style={{ alignItems: 'center' }}>
      <AppText color={colors.muted} style={{ textAlign: 'center' }}>
        {text}
      </AppText>
    </Card>
  );
}

export function Loading() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40 }}>
      <ActivityIndicator size="large" color={colors.primary} />
      <AppText style={{ marginTop: 12 }}>Loading…</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 18, paddingBottom: 48 },
  button: {
    minHeight: MIN_TAP,
    borderRadius: 14,
    paddingHorizontal: 20,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 6,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: 14,
    padding: 18,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: MIN_TAP + 10 },
  input: {
    backgroundColor: colors.card,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: MIN_TAP,
    color: colors.text,
  },
  choiceWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16 },
  choice: {
    minHeight: MIN_TAP - 6,
    paddingHorizontal: 18,
    borderRadius: 30,
    borderWidth: 2,
    borderColor: colors.primary,
    justifyContent: 'center',
    backgroundColor: colors.card,
  },
});
