import type { Timestamp } from 'firebase/firestore';

export type Role = 'member' | 'admin';
/** pending = signed up, waiting for an admin; suspended = blocked. */
export type Status = 'pending' | 'active' | 'suspended';

/** users/{uid}: visible to the person, admins and group leaders. */
export interface UserProfile {
  uid: string;
  displayName: string;
  role: Role;
  status: Status;
  /** Group ids this person belongs to (e.g. "music-ministry", "deacons"). Set by admins/leaders. */
  groups: string[];
  /** Groups this person leads. Set by admins. */
  leaderOf: string[];
  /** Member may switch off event reminders; announcements always arrive. */
  remindersEnabled: boolean;
}

/** users/{uid}/private/info: only the person, admins and the server. */
export interface PrivateInfo {
  phoneNumber?: string;
  email?: string;
  pushTokens?: string[];
}

export interface Group {
  id: string;
  name: string;
  description?: string;
  /** listed = everyone can see the group exists; unlisted = only its members, leaders and admins. Admins set this. */
  visibility: 'listed' | 'unlisted';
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
  /** Set by the server: true when tied to a hidden (unlisted) group. */
  hidden?: boolean;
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
  /** Announcements only: photos (admins only), stored under announcements/{mediaId}/. */
  attachments?: Attachment[];
  /** Storage folder of the photos; repeats of one announcement share it. */
  mediaId?: string;
}

export interface Channel {
  id: string;
  name: string;
  description: string;
  /** Empty = open to every member. Otherwise only these groups (and admins). */
  groups: string[];
  /** everyone = anyone who can see the room; leaders = admins and the room's group leaders. */
  postPolicy?: 'everyone' | 'leaders';
  /** Set by the server: true when tied to a hidden (unlisted) group. */
  hidden?: boolean;
  lastMessageAt?: Timestamp;
  lastMessageText?: string;
}

/** A photo or audio file attached to a chat message (the file lives in Firebase Storage at `path`). */
export interface Attachment {
  type: 'image' | 'audio';
  path: string;
  name: string;
  contentType: string;
  size?: number;
  width?: number;
  height?: number;
}

export interface Message {
  id: string;
  text: string;
  uid: string;
  authorName: string;
  createdAt?: Timestamp;
  attachments?: Attachment[];
  /** Pinned to the top of the room by an admin or the room's leader. */
  pinned?: boolean;
  pinnedAt?: Timestamp;
  pinnedBy?: string;
}

export interface Video {
  id: string;
  title: string;
  url: string;
  thumbnail: string;
  publishedAt: Timestamp;
}

/** joinRequests/{groupId}_{uid} */
export interface JoinRequest {
  id: string;
  uid: string;
  groupId: string;
  groupName: string;
  displayName: string;
  status: 'pending' | 'approved' | 'declined' | 'cancelled';
  createdAt?: Timestamp;
}
