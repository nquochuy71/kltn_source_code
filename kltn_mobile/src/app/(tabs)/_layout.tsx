import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BrandColors, BottomTabInset, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useNotificationBadge } from '@/hooks/use-notification-badge';
import { useChatStore } from '@/stores/chat.store';

export default function TabsLayout() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  useNotificationBadge();
  const chatUnread = useChatStore(state => state.unreadCount);
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: BrandColors.primary,
        tabBarInactiveTintColor: theme.textSecondary,
        tabBarStyle: {
          backgroundColor: theme.background,
          borderTopColor: theme.border,
          borderTopWidth: 1,
          height: Math.max(BottomTabInset, 64 + insets.bottom),
          paddingBottom: insets.bottom,
          paddingTop: Spacing.one,
          elevation: 8,
          shadowColor: '#000000',
          shadowOffset: { width: 0, height: -2 },
          shadowOpacity: 0.05,
          shadowRadius: 8,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Tổng quan',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'grid' : 'grid-outline'} size={size} color={typeof color === 'number' ? theme.text : color ?? theme.text} />
          ),
        }}
      />
      <Tabs.Screen
        name="tasks"
        options={{
          title: 'Công việc',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'clipboard' : 'clipboard-outline'} size={size} color={typeof color === 'number' ? theme.text : color ?? theme.text} />
          ),
        }}
      />
      <Tabs.Screen
        name="attendance"
        options={{
          title: 'Chấm công',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'finger-print' : 'finger-print-outline'} size={size + 2} color={typeof color === 'number' ? theme.text : color ?? theme.text} />
          ),
        }}
      />
      <Tabs.Screen
        name="chat"
        options={{
          title: 'Chat',
          tabBarBadge: chatUnread ? (chatUnread > 99 ? '99+' : chatUnread) : undefined,
          tabBarBadgeStyle: { backgroundColor: theme.unreadBadge, color: theme.onUnreadBadge },
          tabBarAccessibilityLabel: chatUnread ? `Chat, ${chatUnread} tin nhắn chưa đọc` : 'Chat',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'chatbubbles' : 'chatbubbles-outline'} size={size} color={typeof color === 'number' ? theme.text : color ?? theme.text} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Cá nhân',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'person' : 'person-outline'} size={size} color={typeof color === 'number' ? theme.text : color ?? theme.text} />
          ),
        }}
      />
    </Tabs>
  );
}
