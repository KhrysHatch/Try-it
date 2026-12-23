import React, { useEffect } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { setAudioModeAsync } from 'expo-audio';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { colors, TextScaleProvider, useFontSize } from './src/theme';
import { AuthProvider, useAuth } from './src/services/auth';
import { registerForPush } from './src/services/notifications';
import { onOpenRequest, refreshWebPush, registerServiceWorker } from './src/services/webPush';
import { navigationRef, RootStackParamList } from './src/navigation';
import { Loading } from './src/components/ui';

import LoginScreen from './src/screens/LoginScreen';
import NameScreen from './src/screens/NameScreen';
import HomeScreen from './src/screens/HomeScreen';
import CalendarScreen from './src/screens/CalendarScreen';
import EventDetailScreen from './src/screens/EventDetailScreen';
import SermonsScreen from './src/screens/SermonsScreen';
import CommunityScreen from './src/screens/CommunityScreen';
import ChannelScreen from './src/screens/ChannelScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import AdminHomeScreen from './src/screens/admin/AdminHomeScreen';
import AnnounceScreen from './src/screens/admin/AnnounceScreen';
import ScheduledScreen from './src/screens/admin/ScheduledScreen';
import GroupsScreen from './src/screens/admin/GroupsScreen';
import MembersScreen from './src/screens/admin/MembersScreen';
import MemberDetailScreen from './src/screens/admin/MemberDetailScreen';
import NewChannelScreen from './src/screens/admin/NewChannelScreen';
import GroupScreen from './src/screens/GroupScreen';
import JoinRequestsScreen from './src/screens/admin/JoinRequestsScreen';
import PreviewBanner from './src/components/PreviewBanner';
import InstallHelpScreen from './src/screens/InstallHelpScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator();

const navTheme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: colors.background, primary: colors.primary, text: colors.text },
};

/** Five tabs, each with a big icon AND a word under it. */
function Tabs() {
  const labelSize = useFontSize('caption');
  const headerSize = useFontSize('heading');
  const tabIcon =
    (name: React.ComponentProps<typeof Ionicons>['name']) =>
    ({ color }: { color: string }) => <Ionicons name={name} size={30} color={color} />;
  return (
    <Tab.Navigator
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontSize: labelSize - 2, fontWeight: '700' },
        tabBarStyle: { height: 92, paddingTop: 8, paddingBottom: 14, borderTopWidth: 2, borderTopColor: colors.border },
        headerTitleStyle: { fontSize: headerSize, fontWeight: '700', color: colors.primary },
        headerStyle: { backgroundColor: colors.background },
      }}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ tabBarIcon: tabIcon('home') }} />
      <Tab.Screen name="Calendar" component={CalendarScreen} options={{ tabBarIcon: tabIcon('calendar') }} />
      <Tab.Screen name="Sermons" component={SermonsScreen} options={{ tabBarIcon: tabIcon('play-circle') }} />
      <Tab.Screen name="Community" component={CommunityScreen} options={{ tabBarIcon: tabIcon('chatbubbles') }} />
      <Tab.Screen name="Settings" component={SettingsScreen} options={{ title: 'Me', tabBarIcon: tabIcon('person-circle') }} />
    </Tab.Navigator>
  );
}

function Root() {
  const { user, profile, isAdmin, isLeader, loading } = useAuth();
  const headerSize = useFontSize('heading');

  // Let sermon/hymn audio play even when an iPhone's silent switch is on.
  useEffect(() => {
    if (Platform.OS !== 'web') setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
  }, []);

  // Register this phone for push once signed in.
  useEffect(() => {
    if (!user) return;
    if (Platform.OS === 'web') refreshWebPush(user.uid);
    else registerForPush(user.uid).catch((e) => console.warn('Push registration failed', e));
  }, [user]);

  // Website: the notification helper, and opening the right screen when a notification is tapped
  // (the helper opens "/?event=…", or messages an app that is already open).
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    registerServiceWorker();
    const openUrl = (url: string, tries = 0) => {
      const eventId = new URL(url, window.location.origin).searchParams.get('event');
      if (!eventId) return;
      if (!navigationRef.isReady()) {
        if (tries < 50) setTimeout(() => openUrl(url, tries + 1), 200);
        return;
      }
      navigationRef.navigate('EventDetail', { eventId });
    };
    if (window.location.search.includes('event=')) {
      openUrl(window.location.href);
      window.history.replaceState(null, '', '/');
    }
    return onOpenRequest((url) => openUrl(url));
  }, []);

  // Tapping a reminder opens that event; tapping an announcement opens Home.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const open = (data: Record<string, unknown> | undefined) => {
      if (!navigationRef.isReady()) return;
      if (typeof data?.eventId === 'string') navigationRef.navigate('EventDetail', { eventId: data.eventId });
    };
    const sub = Notifications.addNotificationResponseReceivedListener((r) =>
      open(r.notification.request.content.data as Record<string, unknown>),
    );
    const last = Notifications.getLastNotificationResponse();
    if (last) setTimeout(() => open(last.notification.request.content.data as Record<string, unknown>), 500);
    return () => sub.remove();
  }, []);

  if (loading) return <Loading />;
  if (!user) return <LoginScreen />;
  if (profile && !profile.displayName) return <NameScreen />;

  return (
    <View style={{ flex: 1 }}>
    <PreviewBanner />
    <Stack.Navigator
      screenOptions={({ navigation }) => ({
        headerTitleStyle: { fontSize: headerSize, fontWeight: '700' },
        headerTintColor: colors.primary,
        headerBackTitle: 'Back', // always show the word "Back", not just an arrow
        headerStyle: { backgroundColor: colors.background },
        // The web header shows only an arrow by default; give it the word too.
        ...(Platform.OS === 'web'
          ? {
              headerLeft: ({ canGoBack }: { canGoBack?: boolean }) =>
                canGoBack ? (
                  <Pressable
                    onPress={() => navigation.goBack()}
                    accessibilityRole="button"
                    accessibilityLabel="Back"
                    style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingLeft: 12, paddingRight: 16 }}
                  >
                    <Ionicons name="chevron-back" size={headerSize + 4} color={colors.primary} />
                    <Text style={{ color: colors.primary, fontSize: headerSize - 2, fontWeight: '700' }}>Back</Text>
                  </Pressable>
                ) : null,
            }
          : {}),
      })}
    >
      <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
      <Stack.Screen name="EventDetail" component={EventDetailScreen} options={{ title: 'Event' }} />
      <Stack.Screen name="InstallHelp" component={InstallHelpScreen} options={{ title: 'Add to Your Phone' }} />
      <Stack.Screen name="Channel" component={ChannelScreen} options={({ route }) => ({ title: route.params.name })} />
      <Stack.Screen name="Group" component={GroupScreen} options={{ title: 'Group' }} />
      {(isAdmin || isLeader) && (
        // Leaders get these screens too, but each one only offers what firestore.rules allows them.
        <Stack.Group>
          <Stack.Screen name="Announce" component={AnnounceScreen} options={{ title: 'Announcement' }} />
          <Stack.Screen name="Scheduled" component={ScheduledScreen} options={{ title: 'Notifications' }} />
          <Stack.Screen name="Members" component={MembersScreen} options={{ title: 'Members' }} />
          <Stack.Screen name="MemberDetail" component={MemberDetailScreen} options={{ title: 'Member' }} />
          <Stack.Screen name="JoinRequests" component={JoinRequestsScreen} options={{ title: 'Join Requests' }} />
        </Stack.Group>
      )}
      {isAdmin && (
        <Stack.Group>
          <Stack.Screen name="AdminHome" component={AdminHomeScreen} options={{ title: 'Calendar & Reminders' }} />
          <Stack.Screen name="Groups" component={GroupsScreen} options={{ title: 'Groups' }} />
          <Stack.Screen name="NewChannel" component={NewChannelScreen} options={{ title: 'New Chat Room' }} />
        </Stack.Group>
      )}
    </Stack.Navigator>
    </View>
  );
}

/** On a computer screen, keep the app a comfortable reading width in the middle. */
function WebFrame({ children }: { children: React.ReactNode }) {
  if (Platform.OS !== 'web') return <>{children}</>;
  return (
    <View style={{ flex: 1, backgroundColor: '#E9E4DA', alignItems: 'center' }}>
      <View style={{ flex: 1, width: '100%', maxWidth: 820, backgroundColor: colors.background, boxShadow: '0 0 24px rgba(0,0,0,0.12)' }}>
        {children}
      </View>
    </View>
  );
}

export default function App() {
  return (
    <WebFrame>
    <SafeAreaProvider>
      <TextScaleProvider>
        <AuthProvider>
          <NavigationContainer ref={navigationRef} theme={navTheme}>
            <StatusBar style="dark" />
            <Root />
          </NavigationContainer>
        </AuthProvider>
      </TextScaleProvider>
    </SafeAreaProvider>
    </WebFrame>
  );
}
