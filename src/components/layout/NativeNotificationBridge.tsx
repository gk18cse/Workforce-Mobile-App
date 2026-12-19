import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../features/auth/useAuth';
import {
  registerAndroidPushNotifications,
  unregisterAndroidPushNotifications,
  updatePushNotificationCallbacks,
} from '../../lib/pushNotifications';
import { useToast } from '../ui/useToast';

export function NativeNotificationBridge() {
  const { status, user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  useEffect(() => {
    if (status !== 'authenticated' || !user) {
      return;
    }

    const callbacks = {
      role: user.role,
      onForegroundNotification: (payload: { title: string; body: string }) => {
        showToast(payload.title, payload.body, 'info');
        void queryClient.invalidateQueries({
          queryKey: ['notifications', user.organizationId, user.id],
        });
        void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      },
      onNavigate: (targetPath: string) => {
        void queryClient.invalidateQueries({
          queryKey: ['notifications', user.organizationId, user.id],
        });
        navigate(targetPath);
      },
    };

    updatePushNotificationCallbacks(callbacks);
    void registerAndroidPushNotifications(callbacks);
  }, [status, user, navigate, queryClient, showToast]);

  useEffect(() => {
    if (status === 'unauthenticated') {
      void unregisterAndroidPushNotifications({ skipBackendDelete: true });
    }
  }, [status]);

  return null;
}
