import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { MobileAuthProvider } from '../src/context/MobileAuthContext';
import { colors } from '../src/theme/tokens';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <MobileAuthProvider>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: colors.bg },
            headerTintColor: colors.text,
            headerTitleStyle: { fontWeight: '700' },
            contentStyle: { backgroundColor: colors.bg },
          }}
        >
          <Stack.Screen name="index" options={{ title: 'TutorPulse' }} />
          <Stack.Screen name="(auth)/login" options={{ title: 'Sign In' }} />
          <Stack.Screen name="(auth)/register" options={{ title: 'Register' }} />
          <Stack.Screen name="(student)/index" options={{ title: 'Student Hub' }} />
          <Stack.Screen name="(teacher)/index" options={{ title: 'Teacher Studio' }} />
          <Stack.Screen name="(admin)/index" options={{ title: 'Admin Command' }} />
          <Stack.Screen name="security" options={{ title: 'Security & 2FA' }} />
        </Stack>
      </MobileAuthProvider>
    </SafeAreaProvider>
  );
}
