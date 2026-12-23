/** Phone apps: the website's install and notification helpers do nothing here (see webPush.web.ts). */
import { Platform } from 'react-native';

export type DeviceKind = 'iphone' | 'android' | 'computer';
export type PushState = 'on' | 'off' | 'blocked' | 'needs-install' | 'unsupported';

export const deviceKind = (): DeviceKind => (Platform.OS === 'ios' ? 'iphone' : 'android');
export const isInstalled = () => true;
export const canPromptInstall = () => false;
export const onInstallChange = (_f: () => void) => () => {};
export const promptInstall = async () => false;
export const registerServiceWorker = async () => null;
export const pushState = async (): Promise<PushState> => 'unsupported';
export const enableWebPush = async (_uid: string): Promise<PushState> => 'unsupported';
export const refreshWebPush = async (_uid: string) => {};
export const onOpenRequest = (_f: (url: string) => void) => () => {};
