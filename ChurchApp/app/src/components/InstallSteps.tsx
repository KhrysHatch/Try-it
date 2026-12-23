import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText, BigButton, Card, Choice } from './ui';
import { colors, useFontSize } from '../theme';
import { canPromptInstall, deviceKind, DeviceKind, isInstalled, onInstallChange, promptInstall } from '../services/webPush';

type Step = { icon: React.ComponentProps<typeof Ionicons>['name']; title: string; detail?: string };

const STEPS: Record<DeviceKind, Step[]> = {
  iphone: [
    { icon: 'compass-outline', title: 'Open this page in Safari', detail: 'Safari is the blue compass app that came with your iPhone.' },
    { icon: 'share-outline', title: 'Tap the Share button', detail: 'The square with an arrow pointing up. It’s at the bottom of the screen (at the top on an iPad).' },
    { icon: 'add-circle-outline', title: 'Scroll down and tap “Add to Home Screen”', detail: 'If you don’t see it, swipe up on the list of choices.' },
    { icon: 'checkmark-circle-outline', title: 'Tap “Add” in the top corner' },
    { icon: 'home-outline', title: 'Open St. Luke from your Home Screen', detail: 'Sign in once more (iPhone keeps the app separate from Safari), then tap “Turn On Notifications”.' },
  ],
  android: [
    { icon: 'logo-chrome', title: 'Open this page in Chrome' },
    { icon: 'ellipsis-vertical', title: 'Tap the menu (three dots) in the top corner' },
    { icon: 'download-outline', title: 'Tap “Install app” or “Add to Home screen”' },
    { icon: 'checkmark-circle-outline', title: 'Tap “Install”' },
    { icon: 'home-outline', title: 'Open St. Luke from your home screen', detail: 'Then tap “Turn On Notifications” to get reminders and announcements.' },
  ],
  computer: [
    { icon: 'desktop-outline', title: 'In Chrome or Edge, look at the right end of the address bar', detail: 'Click the small “Install” icon (a screen with an arrow) and choose Install.' },
    { icon: 'bookmark-outline', title: 'Or simply bookmark this page', detail: 'In Safari or Firefox, a bookmark works just as well.' },
  ],
};

const NAMES: Record<DeviceKind, string> = { iphone: 'iPhone or iPad', android: 'Android phone', computer: 'Computer' };

/** Large, numbered steps for adding the St. Luke website to a home screen like an app. */
export default function InstallSteps() {
  const [kind, setKind] = useState<DeviceKind>(deviceKind());
  const [offer, setOffer] = useState(canPromptInstall());
  const iconSize = useFontSize('heading') + 10;
  useEffect(() => onInstallChange(() => setOffer(canPromptInstall())), []);

  if (isInstalled()) {
    return (
      <Card style={{ backgroundColor: colors.highlight }}>
        <AppText bold>St. Luke is on this device ✓</AppText>
        <AppText>You opened it from the home screen, so you’re all set.</AppText>
      </Card>
    );
  }

  return (
    <View>
      <AppText color={colors.muted} style={{ marginBottom: 6 }}>Showing steps for:</AppText>
      <Choice
        options={(['iphone', 'android', 'computer'] as DeviceKind[]).map((k) => ({ label: NAMES[k], value: k }))}
        value={kind}
        onChange={setKind}
      />
      {offer && kind !== 'iphone' && (
        <BigButton icon="download-outline" label="Install the St. Luke App" onPress={() => promptInstall()} style={{ marginTop: 12 }} />
      )}
      {offer && kind !== 'iphone' && (
        <AppText color={colors.muted} style={{ marginVertical: 8 }}>Or do it yourself:</AppText>
      )}
      {STEPS[kind].map((s, i) => (
        <Card key={s.title} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14 }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
            <AppText bold color="#fff">{i + 1}</AppText>
          </View>
          <View style={{ flex: 1 }}>
            <AppText bold>{s.title}</AppText>
            {s.detail ? <AppText color={colors.muted}>{s.detail}</AppText> : null}
          </View>
          <Ionicons name={s.icon} size={iconSize} color={colors.primary} />
        </Card>
      ))}
    </View>
  );
}
