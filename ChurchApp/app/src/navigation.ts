import { createNavigationContainerRef } from '@react-navigation/native';

export type RootStackParamList = {
  Tabs: undefined;
  EventDetail: { eventId: string };
  Channel: { channelId: string; name: string };
  AdminHome: undefined;
  Announce: undefined;
  Scheduled: undefined;
  Groups: undefined;
  Members: undefined;
  MemberDetail: { uid: string };
  NewChannel: undefined;
};

export const navigationRef = createNavigationContainerRef<RootStackParamList>();
