import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import type { UserProfile } from '../types';

interface AuthState {
  user: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  loading: boolean;
}

const AuthContext = createContext<AuthState>({ user: null, profile: null, isAdmin: false, loading: true });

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
    const ref = doc(db, 'users', user.uid);
    return onSnapshot(ref, (snap) => {
      if (!snap.exists()) {
        // First sign-in: create a plain member profile (rules forbid self-made admins).
        setDoc(ref, {
          displayName: user.displayName ?? user.email?.split('@')[0] ?? 'Member',
          email: user.email ?? '',
          role: 'member',
          groups: [],
          pushTokens: [],
          remindersEnabled: true,
          createdAt: serverTimestamp(),
        });
        return;
      }
      setProfile({ uid: user.uid, ...(snap.data() as Omit<UserProfile, 'uid'>) });
      setLoading(false);
    });
  }, [user]);

  return (
    <AuthContext.Provider value={{ user, profile, isAdmin: profile?.role === 'admin', loading }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
