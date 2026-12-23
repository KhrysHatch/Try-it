import React, { useState } from 'react';
import { Platform, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AppText, BigButton, Card } from './ui';
import { colors } from '../theme';
import { deviceKind, isInstalled } from '../services/webPush';
import type { RootStackParamList } from '../navigation';

const KEY = 'stluke-install-dismissed';
const TWO_WEEKS = 14 * 86400000;

function dismissedRecently() {
  try {
    return Date.now() - Number(localStorage.getItem(KEY) ?? 0) < TWO_WEEKS;
  } catch {
    return false;
  }
}

/** Website on a phone, not yet on the home screen: offer to show how. */
export default function InstallBanner() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [hidden, setHidden] = useState(
    () => Platform.OS !== 'web' || isInstalled() || deviceKind() === 'computer' || dismissedRecently(),
  );
  if (hidden) return null;
  return (
    <Card style={{ backgroundColor: colors.highlight, borderColor: colors.accent, borderWidth: 2, marginTop: 14 }}>
      <AppText bold>Put St. Luke on your home screen</AppText>
      <AppText style={{ marginTop: 4 }}>Open it like an app and get reminders and announcements on your phone.</AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10 }}>
        <BigButton icon="phone-portrait-outline" label="Show Me How" onPress={() => nav.navigate('InstallHelp')} style={{ flexGrow: 1, marginVertical: 0 }} />
        <BigButton
          variant="secondary"
          label="Not Now"
          onPress={() => {
            try {
              localStorage.setItem(KEY, String(Date.now()));
            } catch {}
            setHidden(true);
          }}
          style={{ flexGrow: 1, marginVertical: 0 }}
        />
      </View>
    </Card>
  );
}
