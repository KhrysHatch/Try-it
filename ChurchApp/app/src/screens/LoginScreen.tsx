import { showAlert } from '../services/dialog';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform } from 'react-native';
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { auth, functions } from '../firebase';
import { CHURCH } from '../config';
import { colors } from '../theme';
import { AppText, BigButton, Field, SafeScreen, Screen } from '../components/ui';
import InstallSteps from '../components/InstallSteps';
import { deviceKind, isInstalled } from '../services/webPush';

type Step = 'phone' | 'code' | 'email';

/**
 * Sign-in is phone-first: type your number, we text a 6-digit code, type it in.
 * No password to remember. Email + password stays available under "Other ways to sign in".
 */
export default function LoginScreen() {
  const [step, setStep] = useState<Step>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [showInstall, setShowInstall] = useState(false);
  // Website on a phone: suggest adding it to the home screen before signing in
  // (an iPhone keeps the home-screen app signed in separately from Safari).
  const offerInstall = Platform.OS === 'web' && !isInstalled() && deviceKind() !== 'computer';

  async function sendCode() {
    if (phone.replace(/\D/g, '').length < 10) {
      showAlert('Almost there', 'Please type your full mobile number, including the area code.');
      return;
    }
    setBusy(true);
    try {
      await httpsCallable(functions, 'startPhoneSignIn')({ phone });
      setCode('');
      setStep('code');
    } catch (e: any) {
      showAlert('We couldn’t send the text', e?.message ?? 'Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function checkCode() {
    if (code.replace(/\D/g, '').length < 6) {
      showAlert('Almost there', 'Please type the 6-digit code from the text message.');
      return;
    }
    setBusy(true);
    try {
      const res = await httpsCallable<{ phone: string; code: string }, { token: string }>(
        functions,
        'finishPhoneSignIn',
      )({ phone, code });
      await signInWithCustomToken(auth, res.data.token);
    } catch (e: any) {
      showAlert('That didn’t work', e?.message ?? 'Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeScreen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Screen>
          <AppText variant="title" style={{ marginTop: 20, textAlign: 'center', color: colors.primary }}>
            {CHURCH.name}
          </AppText>

          {step === 'phone' && (
            <>
              <AppText style={{ textAlign: 'center', marginBottom: 28 }} color={colors.muted}>
                Sign in with your mobile phone. We’ll text you a code — no password needed.
              </AppText>
              <Field
                label="Your mobile phone number"
                value={phone}
                onChangeText={setPhone}
                keyboardType="phone-pad"
                autoComplete="tel"
                textContentType="telephoneNumber"
                placeholder="(555) 555-1234"
              />
              <BigButton icon="chatbubble-ellipses-outline" label="Text Me a Code" onPress={sendCode} loading={busy} />
              <BigButton variant="secondary" label="Other ways to sign in" onPress={() => setStep('email')} />
            </>
          )}

          {step === 'code' && (
            <>
              <AppText style={{ textAlign: 'center', marginBottom: 28 }}>
                We texted a 6-digit code to <AppText bold>{phone}</AppText>. Type it below.
              </AppText>
              <Field
                label="Code from the text message"
                value={code}
                onChangeText={setCode}
                keyboardType="number-pad"
                autoComplete="sms-otp"
                textContentType="oneTimeCode"
                maxLength={6}
                placeholder="123456"
                style={{ letterSpacing: 8, textAlign: 'center' }}
                autoFocus
              />
              <BigButton icon="log-in-outline" label="Sign In" onPress={checkCode} loading={busy} />
              <BigButton variant="secondary" label="Send a new code" onPress={sendCode} disabled={busy} />
              <BigButton variant="secondary" label="Use a different number" onPress={() => setStep('phone')} disabled={busy} />
            </>
          )}

          {step === 'email' && <EmailSignIn onBack={() => setStep('phone')} />}

          {offerInstall && (
            <>
              <BigButton
                variant="secondary"
                icon="phone-portrait-outline"
                label={showInstall ? 'Hide the steps' : 'Add St. Luke to your phone first'}
                onPress={() => setShowInstall(!showInstall)}
                style={{ marginTop: 20 }}
              />
              {showInstall && <InstallSteps />}
            </>
          )}

          <AppText variant="caption" color={colors.muted} style={{ textAlign: 'center', marginTop: 24 }}>
            Need help? Call the church office at {CHURCH.officePhone}.
          </AppText>
        </Screen>
      </KeyboardAvoidingView>
    </SafeScreen>
  );
}

function EmailSignIn({ onBack }: { onBack: () => void }) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!email.trim() || !password) {
      showAlert('Almost there', 'Please type your email and password.');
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
      showAlert('That didn’t work', friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  async function forgot() {
    if (!email.trim()) {
      showAlert('Type your email first', 'Then tap “Forgot password” again and we will email you a link.');
      return;
    }
    await sendPasswordResetEmail(auth, email.trim()).catch(() => {});
    showAlert('Check your email', 'If that address has an account, a reset link is on its way.');
  }

  return (
    <>
      <AppText style={{ textAlign: 'center', marginBottom: 28 }} color={colors.muted}>
        {mode === 'signin' ? 'Sign in with your email and password.' : 'Create an account with your email.'}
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
      <BigButton variant="secondary" icon="call-outline" label="Use my phone instead" onPress={onBack} />
    </>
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
