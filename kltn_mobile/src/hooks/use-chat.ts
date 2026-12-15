import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { chatService } from '@/services/chat.service';
import { chatData, chatError, chatErrorCode, mergeChatConversations, mergeChatMessages } from '@/utils/chat';
import { getAuthSessionVersion } from '@/utils/token-storage';
import { useChatStore } from '@/stores/chat.store';
import type { ChatConversation, ChatConversationDetail, ChatMessage, ChatPickedFile, ChatUser } from '@/utils/types';

type IsCurrent = () => boolean;

// Only the focused screen polls. Each focus owns its requests; old sessions cannot update the UI.
function useChatPolling(load: (valid: IsCurrent) => Promise<void>, reset: () => void, poll = true) {
  const current = useRef<IsCurrent>(() => false);
  useFocusEffect(useCallback(() => {
    let alive = true, running = false;
    const version = getAuthSessionVersion();
    const valid = () => alive && version === getAuthSessionVersion();
    current.current = valid;
    reset();
    const run = async () => {
      if (!valid() || running || (AppState.currentState !== null && AppState.currentState !== 'active')) return;
      running = true;
      try { await load(valid); } finally { running = false; }
    };
    void run();
    const timer = poll ? setInterval(() => { void run(); }, 4000) : undefined;
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void run(); });
    return () => { alive = false; if (timer) clearInterval(timer); subscription.remove(); };
  }, [load, reset, poll]));
  return current;
}

const emptyInbox = { conversations: [] as ChatConversation[], users: [] as ChatUser[], loading: true,
  loadingMore: false, error: '', moreError: '', busyId: '' };

export function useChatInbox(query: string) {
  const [q, setQuery] = useState(query.trim());
  useEffect(() => { const timer = setTimeout(() => setQuery(query.trim()), 300); return () => clearTimeout(timer); }, [query]);
  const [state, setState] = useState(emptyInbox);
  const [revision, setRevision] = useState(0);
  const nextPage = useRef<number | null>(null), paging = useRef(false), opening = useRef(false);
  const initialized = useRef(false);
  const knownIds = useRef(new Set<string>());
  const reset = useCallback(() => {
    nextPage.current = null; initialized.current = false; paging.current = false;
    knownIds.current.clear();
    setState(emptyInbox);
  }, []);
  const load = useCallback(async (valid: IsCurrent) => {
    void revision;
    try {
      if (q) {
        const users = q.length < 2 ? [] : chatData(await chatService.searchUsers(q));
        if (valid()) setState(previous => ({ ...previous, users, error: '', loading: false }));
      } else {
        const page = chatData(await chatService.getConversations());
        if (!valid()) return;
        // New conversations can shift numeric pages; rescan from page 2 when needed.
        if (!initialized.current || page.items.some(item => !knownIds.current.has(item.id))) nextPage.current = page.nextPage;
        page.items.forEach(item => knownIds.current.add(item.id));
        initialized.current = true;
        setState(previous => ({ ...previous, conversations: mergeChatConversations(previous.conversations, page.items), error: '', loading: false }));
      }
    } catch (error) { if (valid()) setState(previous => ({ ...previous, loading: false, error: chatError(error) })); }
  }, [q, revision]);
  const current = useChatPolling(load, reset, !q);
  const loadMore = async () => {
    if (!current.current() || paging.current || nextPage.current === null || q) return;
    const valid = current.current, pageNumber = nextPage.current;
    paging.current = true;
    setState(previous => ({ ...previous, loadingMore: true, moreError: '' }));
    try {
      const page = chatData(await chatService.getConversations(pageNumber));
      if (!valid()) return;
      nextPage.current = page.nextPage;
      page.items.forEach(item => knownIds.current.add(item.id));
      setState(previous => ({ ...previous, conversations: mergeChatConversations(previous.conversations, page.items) }));
    } catch (error) { if (valid()) setState(previous => ({ ...previous, moreError: chatError(error) })); }
    finally { if (valid()) { paging.current = false; setState(previous => ({ ...previous, loadingMore: false })); } }
  };
  const open = async (userId: string) => {
    if (!current.current() || opening.current) return null;
    const valid = current.current;
    opening.current = true;
    setState(previous => ({ ...previous, busyId: userId, error: '' }));
    try { const result = chatData(await chatService.openDirect(userId)); return valid() ? result : null; }
    catch (error) { if (valid()) setState(previous => ({ ...previous, error: chatError(error) })); return null; }
    finally { opening.current = false; if (valid()) setState(previous => ({ ...previous, busyId: '' })); }
  };
  return { ...state, searching: Boolean(query.trim()), searchPending: query.trim() !== q,
    canLoadMore: nextPage.current !== null, loadMore, open, reload: () => setRevision(value => value + 1) };
}

const emptyThread = { conversation: null as ChatConversationDetail | null, items: [] as ChatMessage[], loading: true,
  loadingMore: false, sending: false, creatingMeet: false, error: '', moreError: '', sendError: '', meetError: '', needsGoogleConnection: false,
  readThroughId: null as string | null, readError: '' };

export function useChatThread(id: string) {
  const [state, setState] = useState(emptyThread);
  const [revision, setRevision] = useState(0);
  const initialized = useRef(false), paging = useRef(false), sending = useRef(false);
  const pendingSends = useRef(new Map<string, string>());
  const olderCursor = useRef<string | null>(null), latestId = useRef<string | null>(null);
  const lastMarked = useRef<string | null>(null), reading = useRef(false);
  const reset = useCallback(() => {
    initialized.current = false; paging.current = false; olderCursor.current = null; latestId.current = null;
    lastMarked.current = null;
    setState(emptyThread);
  }, []);
  const load = useCallback(async (valid: IsCurrent) => {
    void revision;
    if (!id) { if (valid()) setState(previous => ({ ...previous, loading: false, error: 'Cuộc hội thoại không hợp lệ.' })); return; }
    try {
      if (!initialized.current) {
        const [conversation, page] = await Promise.all([chatService.getConversation(id).then(chatData), chatService.getMessages(id).then(chatData)]);
        if (!valid()) return;
        olderCursor.current = page.nextCursor; latestId.current = page.items.at(-1)?.id ?? null;
        initialized.current = true;
        setState(previous => ({ ...previous, conversation, items: mergeChatMessages([], page.items), loading: false, error: '', readThroughId: latestId.current }));
      } else {
        // after pagination catches every new message, including bursts larger than one page.
        let more: string | null;
        do {
          const after = latestId.current;
          const page = chatData(await chatService.getMessages(id, after ? { after } : {}));
          if (!valid()) return;
          if (!after) olderCursor.current = page.nextCursor;
          latestId.current = page.items.at(-1)?.id ?? after;
          more = after ? page.nextCursor : null;
          setState(previous => ({ ...previous, items: mergeChatMessages(previous.items, page.items), error: '', readThroughId: latestId.current }));
        } while (more && valid());
      }
    } catch (error) { if (valid()) setState(previous => ({ ...previous, loading: false, error: chatError(error) })); }
  }, [id, revision]);
  const current = useChatPolling(load, reset);
  // After rendering a fetched snapshot, acknowledge it only while this conversation is active.
  // Locally sent messages cannot acknowledge incoming messages that have not been fetched yet.
  useEffect(() => {
    const messageId = state.readThroughId, valid = current.current;
    if (!messageId || state.loading || !valid() || reading.current || lastMarked.current === messageId ||
      (AppState.currentState !== null && AppState.currentState !== 'active')) return;
    reading.current = true;
    void useChatStore.getState().markRead(id, messageId).then(() => {
      if (valid()) { lastMarked.current = messageId; setState(previous => ({ ...previous, readError: '' })); }
    }).catch(() => {
      if (valid()) setState(previous => ({ ...previous, readError: 'Chưa thể cập nhật trạng thái đã đọc. Vui lòng thử lại.' }));
    }).finally(() => { reading.current = false; });
  }, [id, state.readThroughId, state.items, state.loading, current]);
  const loadMore = async () => {
    if (!current.current() || paging.current || !olderCursor.current || !initialized.current) return;
    const valid = current.current, cursor = olderCursor.current;
    paging.current = true;
    setState(previous => ({ ...previous, loadingMore: true, moreError: '' }));
    try {
      const page = chatData(await chatService.getMessages(id, { cursor }));
      if (!valid()) return;
      olderCursor.current = page.nextCursor;
      setState(previous => ({ ...previous, items: mergeChatMessages(previous.items, page.items) }));
    } catch (error) { if (valid()) setState(previous => ({ ...previous, moreError: chatError(error) })); }
    finally { if (valid()) { paging.current = false; setState(previous => ({ ...previous, loadingMore: false })); } }
  };
  const send = async (content: string, files: ChatPickedFile[] = []) => {
    if (!current.current() || sending.current || !initialized.current) return false;
    const valid = current.current;
    const fingerprint = JSON.stringify([getAuthSessionVersion(), id, content.trim(), files.map(file => [file.uri, file.name, file.size])]);
    let clientMessageId = pendingSends.current.get(fingerprint);
    if (!clientMessageId) {
      // This nonce identifies a send attempt, not a credential. Keep it across
      // timeouts/focus changes until the screen acknowledges the same draft.
      clientMessageId = `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
      pendingSends.current.set(fingerprint, clientMessageId);
    }
    sending.current = true;
    setState(previous => ({ ...previous, sending: true, sendError: '' }));
    try {
      const message = chatData(await chatService.sendMessage(id, content.trim(), files, clientMessageId));
      if (!valid()) return false;
      pendingSends.current.delete(fingerprint);
      setState(previous => ({ ...previous, items: mergeChatMessages(previous.items, [message]) }));
      return true;
    } catch (error) { if (valid()) setState(previous => ({ ...previous, sendError: chatError(error) })); return false; }
    finally { sending.current = false; if (valid()) setState(previous => ({ ...previous, sending: false })); }
  };
  const createMeet = async () => {
    if (!current.current() || sending.current || !initialized.current) return null;
    const valid = current.current;
    sending.current = true;
    setState(previous => ({ ...previous, creatingMeet: true, meetError: '', needsGoogleConnection: false }));
    try {
      const message = chatData(await chatService.createMeet(id));
      if (!valid()) return null;
      setState(previous => ({ ...previous, items: mergeChatMessages(previous.items, [message]) }));
      return message;
    } catch (error) {
      if (valid()) setState(previous => ({ ...previous, meetError: chatError(error), needsGoogleConnection:
        ['GOOGLE_OAUTH_NOT_CONNECTED', 'GOOGLE_OAUTH_RECONNECT_REQUIRED'].includes(chatErrorCode(error) || '') }));
      return null;
    } finally { sending.current = false; if (valid()) setState(previous => ({ ...previous, creatingMeet: false })); }
  };
  return { ...state, canLoadMore: olderCursor.current !== null, loadMore, send, createMeet, reload: () => setRevision(value => value + 1) };
}
