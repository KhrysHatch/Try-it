import type { Timestamp } from 'firebase/firestore';

export type Role = 'member' | 'admin';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  role: Role;
  /** Group ids this person belongs to (e.g. "music-ministry", "deacons"). */
  groups: string[];
  pushTokens: string[];
  /** Member may switch off event reminders; announcements always arrive. */
  remindersEnabled: boolean;
}

export interface Group {
  id: string;
  name: string;
  description?: string;
  /** If true, members can join themselves. If false, only admins add people. */
  selfJoin: boolean;
}

export interface ChurchEvent {
  id: string; // Google Calendar event id
  title: string;
  description: string;
  location: string;
  start: Timestamp;
  end: Timestamp;
  allDay: boolean;
  /** Empty = everyone. Otherwise the groups this event is for. */
  groups: string[];
  htmlLink?: string;
}

/** Who a notification goes to. */
export interface Audience {
  type: 'all' | 'groups' | 'users';
  groups?: string[];
  uids?: string[];
}

export type Repeat = 'none' | 'daily' | 'weekly' | 'monthly';

/** One push notification waiting to go out (reminders and announcements alike). */
export interface ScheduledNotification {
  id: string;
  kind: 'reminder' | 'announcement';
  title: string;
  body: string;
  audience: Audience;
  sendAt: Timestamp;
  status: 'scheduled' | 'sending' | 'sent' | 'cancelled' | 'failed';
  repeat: Repeat;
  createdBy: string;
  /** Reminders only. */
  eventId?: string;
  minutesBefore?: number;
  /** True for reminders the system created automatically. */
  auto?: boolean;
  sentAt?: Timestamp;
  recipientCount?: number;
}

export interface Channel {
  id: string;
  name: string;
  description: string;
  /** Empty = open to every member. Otherwise only these groups (and admins). */
  groups: string[];
  lastMessageAt?: Timestamp;
  lastMessageText?: string;
}

export interface Message {
  id: string;
  text: string;
  uid: string;
  authorName: string;
  createdAt?: Timestamp;
}

export interface Video {
  id: string;
  title: string;
  url: string;
  thumbnail: string;
  publishedAt: Timestamp;
}
