import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { doc, onSnapshot, serverTimestamp, writeBatch } from 'firebase/firestore';
import { auth, db } from '../firebase';
import type { UserProfile } from '../types';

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
}

const empty: AuthState = {
  user: null, profile: null, loading: true, isAdmin: false, isActive: false, ledGroups: [], isLeader: false, myGroups: [],
};
const AuthContext = createContext<AuthState>(empty);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => onAuthStateChanged(auth, (u) => {
    setUser(u);
    if (!u) {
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

  const isActive = profile?.status === 'active';
  const ledGroups = isActive ? profile?.leaderOf ?? [] : [];
  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        isActive,
        isAdmin: isActive && profile?.role === 'admin',
        ledGroups,
        isLeader: ledGroups.length > 0,
        myGroups: [...new Set([...(profile?.groups ?? []), ...ledGroups])],
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
