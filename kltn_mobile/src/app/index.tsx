import { Redirect } from 'expo-router';
import { useAuthStore } from '@/stores/auth.store';

export default function IndexScreen() {
  const isAuthenticated = useAuthStore(state => state.isAuthenticated);
  const isCheckingAuth = useAuthStore(state => state.isCheckingAuth);

  // Keep the launch route available while protected screens depend on auth.
  if (isCheckingAuth) return null;

  return <Redirect href={isAuthenticated ? '/(tabs)' : '/(auth)/login'} />;
}
