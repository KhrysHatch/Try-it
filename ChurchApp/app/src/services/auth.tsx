import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { doc, onSnapshot, serverTimestamp, writeBatch } from 'firebase/firestore';
import { auth, db } from '../firebase';
import type { UserProfile } from '../types';

/**
 * "Preview as a member": an admin or leader sees the app exactly as a plain member
 * would (optionally one in certain groups, or one still waiting for approval).
 * It only changes what the app shows; anything they do still happens as themselves.
 */
export interface Preview {
  groups: string[];
  status: 'active' | 'pending';
}

interface AuthState {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  isAdmin: boolean;
  /** Approved by the church office. */
  isActive: boolean;
  /** Group ids this person leads (empty for most members). */
  ledGroups: string[];
  isLeader: boolean;
  /** Groups whose content this person sees: member of, or leads. */
  myGroups: string[];
  /** Admins and leaders may preview the member view. */
  canPreview: boolean;
  preview: Preview | null;
  setPreview: (p: Preview | null) => void;
}

const empty: AuthState = {
  user: null, profile: null, loading: true, isAdmin: false, isActive: false, ledGroups: [], isLeader: false, myGroups: [],
  canPreview: false, preview: null, setPreview: () => {},
};
const AuthContext = createContext<AuthState>(empty);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<Preview | null>(null);

  useEffect(() => onAuthStateChanged(auth, (u) => {
    setUser(u);
    if (!u) {
      setPreview(null);
      setProfile(null);
      setLoading(false);
    }
  }), []);

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    const ref = doc(db, 'users', user.uid);
    return onSnapshot(ref, (snap) => {
      if (!snap.exists()) {
        // First sign-in: create a pending member profile. Only an admin can approve it,
        // add it to groups or give it a role (enforced by firestore.rules).
        const batch = writeBatch(db);
        batch.set(ref, {
          displayName: user.displayName ?? '',
          role: 'member',
          status: 'pending',
          groups: [],
          leaderOf: [],
          remindersEnabled: true,
          createdAt: serverTimestamp(),
        });
        if (user.email) batch.set(doc(db, 'users', user.uid, 'private', 'info'), { email: user.email }, { merge: true });
        batch.commit().catch((e) => console.warn('Profile create failed', e));
        return;
      }
      const d = snap.data();
      setProfile({
        uid: user.uid,
        displayName: d.displayName ?? '',
        role: d.role ?? 'member',
        status: d.status ?? 'pending',
        groups: d.groups ?? [],
        leaderOf: d.leaderOf ?? [],
        remindersEnabled: d.remindersEnabled ?? true,
      });
      setLoading(false);
    });
  }, [user]);

  const realActive = profile?.status === 'active';
  const realAdmin = realActive && profile?.role === 'admin';
  const realLed = realActive ? profile?.leaderOf ?? [] : [];
  const canPreview = realAdmin || realLed.length > 0;
  const previewing = canPreview && preview ? preview : null;

  // While previewing, pretend to be a plain member with the chosen groups and status.
  const shown: UserProfile | null =
    profile && previewing
      ? { ...profile, role: 'member', status: previewing.status, groups: previewing.groups, leaderOf: [] }
      : profile;
  const isActive = shown?.status === 'active';
  const ledGroups = isActive ? shown?.leaderOf ?? [] : [];
  const memberOf = isActive || previewing ? shown?.groups ?? [] : [];

  return (
    <AuthContext.Provider
      value={{
        user,
        profile: shown,
        loading,
        isActive,
        isAdmin: isActive && shown?.role === 'admin',
        ledGroups,
        isLeader: ledGroups.length > 0,
        myGroups: [...new Set([...memberOf, ...ledGroups])],
        canPreview,
        preview: previewing,
        setPreview,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
