import React from 'react';
import { AppText, Screen } from '../components/ui';
import InstallSteps from '../components/InstallSteps';

export default function InstallHelpScreen() {
  return (
    <Screen>
      <AppText variant="title">Add St. Luke to your phone</AppText>
      <AppText style={{ marginBottom: 16 }}>
        It goes on your home screen with its own icon, opens like an app, and can send you reminders and announcements.
      </AppText>
      <InstallSteps />
    </Screen>
  );
}
