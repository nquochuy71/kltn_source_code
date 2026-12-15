import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { chatService } from '@/services/chat.service';
import { chatData, chatError } from '@/utils/chat';
import { getAuthSessionVersion } from '@/utils/token-storage';
import type { ChatAttachmentPage } from '@/utils/types';

type Snapshot = { key: string; conversationId: string; data: ChatAttachmentPage };

export function useChatAttachments(conversationId: string, senderId: string) {
  const key = JSON.stringify([conversationId, senderId]);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState('');
  const [revision, setRevision] = useState(0);
  const requestKey = JSON.stringify([key, revision]);
  const generation = useRef<string | null>(null), focused = useRef(false), session = useRef(0);
  const moreController = useRef<AbortController | null>(null);
  const data = snapshot?.key === key ? snapshot.data : null;

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    const ticket = requestKey, version = getAuthSessionVersion();
    generation.current = ticket;
    session.current = version; focused.current = true;
    setRefreshing(true); setLoadingMore(false); setMoreError(''); setFailure(null);
    void chatService.getAttachments(conversationId, { senderId: senderId || undefined }, controller.signal).then(chatData).then(page => {
      if (!controller.signal.aborted && ticket === generation.current && version === getAuthSessionVersion()) {
        setSnapshot({ key, conversationId, data: page });
      }
    }).catch(error => {
      if (!controller.signal.aborted && ticket === generation.current && version === getAuthSessionVersion()) setFailure({ key, message: chatError(error) });
    }).finally(() => {
      if (!controller.signal.aborted && ticket === generation.current && version === getAuthSessionVersion()) setRefreshing(false);
    });
    return () => {
      focused.current = false; generation.current = null; controller.abort(); moreController.current?.abort(); moreController.current = null;
    };
  }, [conversationId, senderId, key, requestKey, setRefreshing, setLoadingMore, setMoreError, setFailure, setSnapshot]));

  const loadMore = async () => {
    if (!focused.current || refreshing || !data?.nextCursor || moreController.current || session.current !== getAuthSessionVersion()) return;
    const controller = new AbortController(), ticket = generation.current, version = session.current;
    moreController.current = controller; setLoadingMore(true); setMoreError('');
    try {
      const page = chatData(await chatService.getAttachments(conversationId, { senderId: senderId || undefined, cursor: data.nextCursor }, controller.signal));
      if (controller.signal.aborted || ticket !== generation.current || version !== getAuthSessionVersion()) return;
      setSnapshot(current => current?.key === key ? { ...current, data: { ...page,
        items: [...new Map([...current.data.items, ...page.items].map(file => [file.id, file])).values()],
      } } : current);
    } catch (error) {
      if (!controller.signal.aborted && ticket === generation.current && version === getAuthSessionVersion()) setMoreError(chatError(error));
    } finally {
      if (moreController.current === controller) moreController.current = null;
      if (!controller.signal.aborted && ticket === generation.current && version === getAuthSessionVersion()) setLoadingMore(false);
    }
  };

  const error = failure?.key === key ? failure.message : '';
  return { data, senders: snapshot?.conversationId === conversationId ? snapshot.data.senders : [],
    loading: !data && !error, refreshing, loadingMore, error, moreError, loadMore,
    reload: () => { moreController.current?.abort(); moreController.current = null; generation.current = null; setRevision(value => value + 1); },
  };
}
