/**
 * Shared navigation handle for requests that originate outside React
 * (TASK-WW-009).
 *
 * The home-screen widget cannot pass navigation params through a URL scheme,
 * so MainActivity stores a one-shot request and `WidgetLaunchHandler` navigates
 * through this ref. It is attached to the single `NavigationContainer` in
 * `App.tsx`, which keeps the widget independent of the auth stack: a word
 * request is only actionable once the main (serverless) stack is mounted.
 */
import { createNavigationContainerRef } from '@react-navigation/native';

import type { MainStackParamList } from './types';

/** The app's single navigation container ref, typed for the main stack. */
export const navigationRef = createNavigationContainerRef<MainStackParamList>();
