import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { MobileAuthProvider } from '../src/context/MobileAuthContext';

export default function RootLayout() {
  return (
    <MobileAuthProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: '#020617' },
          headerTintColor: '#f8fafc',
          contentStyle: { backgroundColor: '#020617' },
        }}
      >
        <Stack.Screen name="index" options={{ title: 'TutorPulse' }} />
        <Stack.Screen name="(auth)/login" options={{ title: 'Sign In' }} />
        <Stack.Screen name="(auth)/register" options={{ title: 'Register' }} />
        <Stack.Screen name="(student)/index" options={{ title: 'Student Hub' }} />
        <Stack.Screen name="(teacher)/index" options={{ title: 'Teacher Studio' }} />
        <Stack.Screen name="(admin)/index" options={{ title: 'Admin Command' }} />
      </Stack>
    </MobileAuthProvider>
  );
}
