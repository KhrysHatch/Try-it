import { showAlert } from '../services/dialog';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform } from 'react-native';
import { doc, updateDoc } from 'firebase/firestore';
import { signOut, updateProfile } from 'firebase/auth';
import { auth, db } from '../firebase';
import { colors } from '../theme';
import { AppText, BigButton, Field, SafeScreen, Screen } from '../components/ui';
import { useAuth } from '../services/auth';

/** Shown once after a first phone sign-in, so the office knows who is asking to join. */
export default function NameScreen() {
  const { user } = useAuth();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    const n = name.trim();
    if (n.length < 2) return showAlert('Almost there', 'Please type your first and last name.');
    setBusy(true);
    try {
      await updateDoc(doc(db, 'users', user!.uid), { displayName: n.slice(0, 60) });
      await updateProfile(user!, { displayName: n.slice(0, 60) }).catch(() => {});
    } catch (e: any) {
      showAlert('Could not save', e?.message ?? '');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeScreen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Screen>
          <AppText variant="title" color={colors.primary} style={{ marginTop: 20 }}>
            Welcome!
          </AppText>
          <AppText style={{ marginBottom: 24 }}>What’s your name? This is how others will see you in the app.</AppText>
          <Field label="Your name" value={name} onChangeText={setName} autoComplete="name" placeholder="First and last name" autoFocus />
          <BigButton label="Continue" icon="arrow-forward" onPress={save} loading={busy} />
          <BigButton variant="secondary" label="Sign out" onPress={() => signOut(auth)} />
        </Screen>
      </KeyboardAvoidingView>
    </SafeScreen>
  );
}
