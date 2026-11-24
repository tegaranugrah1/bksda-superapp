import React from 'react';
import { Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider } from './src/features/auth/AuthProvider';
import { ThemeProvider } from './src/theme/ThemeContext';
import RootNavigation from './src/navigation';

export default function App() {
  const navRef = useNavigationContainerRef();

  React.useEffect(() => {
    if (Platform.OS !== 'web') return;
    // Blur focused control before React Navigation marks an outgoing web screen aria-hidden.
    return navRef.addListener('__unsafe_action__', (event) => {
      if (event.data.noop || event.data.action.type === 'SET_PARAMS' || typeof document === 'undefined') {
        return;
      }
      const active = document.activeElement as { blur?: () => void } | null;
      if (active && active !== (document.body as unknown)) active.blur?.();
    });
  }, [navRef]);

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AuthProvider>
          <NavigationContainer ref={navRef}>
            <RootNavigation />
            <StatusBar style="auto" />
          </NavigationContainer>
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
