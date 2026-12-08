import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform } from 'react-native';
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import { auth } from '../firebase';
import { CHURCH } from '../config';
import { colors } from '../theme';
import { AppText, BigButton, Field, SafeScreen, Screen } from '../components/ui';

export default function LoginScreen() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!email.trim() || !password) {
      Alert.alert('Almost there', 'Please type your email and password.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signin') {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } else {
        if (!name.trim()) throw new Error('Please type your name.');
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(cred.user, { displayName: name.trim() });
      }
    } catch (e: any) {
      Alert.alert('That didn’t work', friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  async function forgot() {
    if (!email.trim()) {
      Alert.alert('Type your email first', 'Then tap “Forgot password” again and we will email you a link.');
      return;
    }
    await sendPasswordResetEmail(auth, email.trim()).catch(() => {});
    Alert.alert('Check your email', 'If that address has an account, a reset link is on its way.');
  }

  return (
    <SafeScreen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Screen>
          <AppText variant="title" style={{ marginTop: 20, textAlign: 'center', color: colors.primary }}>
            {CHURCH.name}
          </AppText>
          <AppText style={{ textAlign: 'center', marginBottom: 28 }} color={colors.muted}>
            {mode === 'signin' ? 'Sign in to see events, announcements and chats.' : 'Create your account. It only takes a minute.'}
          </AppText>

          {mode === 'signup' && (
            <Field label="Your name" value={name} onChangeText={setName} autoComplete="name" placeholder="First and last name" />
          )}
          <Field
            label="Email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
            placeholder="you@example.com"
          />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete={mode === 'signin' ? 'password' : 'new-password'}
            placeholder={mode === 'signup' ? 'At least 6 characters' : ''}
          />

          <BigButton label={mode === 'signin' ? 'Sign In' : 'Create Account'} onPress={submit} loading={busy} icon="log-in-outline" />
          <BigButton
            variant="secondary"
            label={mode === 'signin' ? 'I’m new — create an account' : 'I already have an account'}
            onPress={() => setMode(mode === 'signin' ? 'signup' : 'signin')}
          />
          {mode === 'signin' && <BigButton variant="secondary" label="Forgot password" onPress={forgot} />}

          <AppText variant="caption" color={colors.muted} style={{ textAlign: 'center', marginTop: 24 }}>
            Need help? Call the church office at {CHURCH.officePhone}.
          </AppText>
        </Screen>
      </KeyboardAvoidingView>
    </SafeScreen>
  );
}

function friendlyError(e: any): string {
  const code: string = e?.code ?? '';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found'))
    return 'That email and password don’t match. Please check them and try again.';
  if (code.includes('email-already-in-use')) return 'There is already an account with that email. Try signing in instead.';
  if (code.includes('weak-password')) return 'Please choose a password with at least 6 characters.';
  if (code.includes('invalid-email')) return 'That email address doesn’t look right.';
  if (code.includes('network')) return 'We couldn’t reach the internet. Please check your connection.';
  return e?.message ?? 'Something went wrong. Please try again.';
}
