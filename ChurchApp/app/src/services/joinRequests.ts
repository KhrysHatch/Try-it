import { arrayUnion, doc, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from './auth';
import { useCollection } from './data';
import type { Group, JoinRequest, UserProfile } from '../types';

const requestId = (groupId: string, uid: string) => `${groupId}_${uid}`;

/** Ask to join a visible group (or ask again after withdrawing / after being removed). */
export async function askToJoin(group: Group, me: UserProfile, existing?: JoinRequest) {
  const ref = doc(db, 'joinRequests', requestId(group.id, me.uid));
  if (existing) {
    await updateDoc(ref, { status: 'pending', createdAt: serverTimestamp() });
  } else {
    await setDoc(ref, {
      uid: me.uid,
      groupId: group.id,
      groupName: group.name,
      displayName: me.displayName,
      status: 'pending',
      createdAt: serverTimestamp(),
    });
  }
}

export const withdrawRequest = (r: JoinRequest) => updateDoc(doc(db, 'joinRequests', r.id), { status: 'cancelled' });

/** Approve: add them to the group and mark the request, in one all-or-nothing step. */
export async function decide(r: JoinRequest, approve: boolean, deciderUid: string) {
  const batch = writeBatch(db);
  if (approve) batch.update(doc(db, 'users', r.uid), { groups: arrayUnion(r.groupId) });
  batch.update(doc(db, 'joinRequests', r.id), {
    status: approve ? 'approved' : 'declined',
    decidedBy: deciderUid,
    decidedAt: serverTimestamp(),
  });
  await batch.commit();
}

/** The signed-in member's own requests, by group id. */
export function useMyRequests() {
  const { user } = useAuth();
  const { items } = useCollection<JoinRequest>(user ? 'joinRequests' : null, [where('uid', '==', user?.uid ?? '')], [user?.uid]);
  return Object.fromEntries(items.map((r) => [r.groupId, r])) as Record<string, JoinRequest>;
}

/** Pending requests this person can decide: all for admins, their groups' for leaders. */
export function usePendingRequests() {
  const { isAdmin, ledGroups } = useAuth();
  const key = ledGroups.join(',');
  const path = isAdmin || ledGroups.length ? 'joinRequests' : null;
  const constraints = isAdmin
    ? [where('status', '==', 'pending')]
    : [where('groupId', 'in', ledGroups.slice(0, 30)), where('status', '==', 'pending')];
  return useCollection<JoinRequest>(path, constraints, [isAdmin, key]);
}
