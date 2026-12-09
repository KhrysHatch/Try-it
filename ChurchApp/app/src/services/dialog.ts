import { Alert, Platform } from 'react-native';

type Button = { text: string; style?: 'cancel' | 'destructive' | 'default'; onPress?: () => void };

/**
 * Alert.alert works on phones but does nothing in a web browser, so on the web
 * use the browser's own OK/Cancel dialog. Every dialog in this app is either a
 * message, or "Cancel" + one action, which maps cleanly onto confirm().
 */
export function showAlert(title: string, message?: string, buttons?: Button[]) {
  if (Platform.OS !== 'web') {
    Alert.alert(title, message, buttons);
    return;
  }
  const text = message ? `${title}\n\n${message}` : title;
  const actions = (buttons ?? []).filter((b) => b.style !== 'cancel');
  if (actions.length === 0) {
    window.alert(text);
    buttons?.[0]?.onPress?.();
    return;
  }
  if (window.confirm(text)) actions[0].onPress?.();
  else buttons?.find((b) => b.style === 'cancel')?.onPress?.();
}
