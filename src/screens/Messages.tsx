import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, Send } from 'lucide-react';
import { describeError, markConversationRead, sendMessage, subscribeToMessages } from '../lib/marketplaceService.js';
import { isConversationUnread, validateMessageText } from '../lib/marketplaceValidation.js';
import { providerHref, serviceHref } from '../lib/routes.js';
import { formatDateTime, relativeTime, toMillis } from '../lib/international.js';
import { t } from '../lib/i18n.js';
import { Avatar, EmptyState, ErrorBox, ScreenHeader, Skeletons, Spinner } from '../components/ui.js';
import { useApp } from '../app/AppContext.js';
import type { ChatMessage, Conversation } from '../types.js';

const otherOf = (c: Conversation, uid: string) => {
  const id = c.participantIds.find(p => p !== uid) ?? '';
  return { id, name: c.participantNames?.[id] ?? 'Member' };
};

export const MessagesScreen: React.FC = () => {
  const { user, conversations } = useApp();
  const uid = user?.uid ?? '';
  const { load } = conversations;
  useEffect(() => { void load(true); }, [load]);
  return (
    <div className="page wide">
      <div className="stack">
        <ScreenHeader big title={t('messages.title')} />
        {conversations.error && <ErrorBox message={conversations.error} onRetry={() => load(true)} />}
        {conversations.loading && conversations.items.length === 0 ? <Skeletons count={3} /> : conversations.items.length === 0 && !conversations.error ? (
          <EmptyState icon={<MessageCircle />} title="No conversations yet" body={t('messages.empty')} action={<a className="btn btn-primary btn-sm" href="#/marketplace">Browse services</a>} />
        ) : (
          <div className="stack" style={{ gap: 10 }}>
            {conversations.items.map(c => {
              const o = otherOf(c, uid);
              const unread = isConversationUnread(c, uid);
              return (
                <a key={c.id} className={`msg-row${unread ? ' unread' : ''}`} href={`#/messages/${encodeURIComponent(c.id)}`}>
                  <Avatar name={o.name} />
                  <div className="grow">
                    <div className="row between"><b className="clamp1">{o.name}</b><span className="faint small">{relativeTime(c.updatedAt)}</span></div>
                    <div className={`clamp1 small ${unread ? '' : 'muted'}`} style={unread ? { fontWeight: 600 } : undefined}>{c.lastMessage || 'No messages yet'}</div>
                  </div>
                  {unread && <span className="unread-dot" aria-label="Unread" />}
                </a>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export const ConversationScreen: React.FC<{ id: string }> = ({ id }) => {
  const { user, conversations, restriction } = useApp();
  const uid = user?.uid ?? '';
  const [thread, setThread] = useState<{ id: string; items: ChatMessage[] } | null>(null);
  const [accessible, setAccessible] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const { load } = conversations;
  const conversation = conversations.items.find(c => c.id === id);
  const messages = thread && thread.id === id ? thread.items : null;

  useEffect(() => { void load(); }, [load]);
  const readMark = useRef<{ id: string; stamp: number } | null>(null);
  useEffect(() => {
    readMark.current = null;
    setError('');
    setAccessible(true);
    return subscribeToMessages(
      id,
      rows => { setAccessible(true); setError(''); setThread({ id, items: rows }); },
      msg => { setAccessible(false); setError(msg); setThread({ id, items: [] }); }
    );
  }, [id]);
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }); }, [messages?.length]);

  // Mark as read when opened and whenever a message from the other person arrives.
  const lastFromOther = useMemo(() => [...(messages ?? [])].reverse().find(m => m.senderId !== uid), [messages, uid]);
  useEffect(() => {
    if (!uid || !messages || !accessible) return;
    const stamp = toMillis(lastFromOther?.createdAt);
    if (conversation && !isConversationUnread(conversation, uid) && !lastFromOther) return;
    if (readMark.current?.id === id && readMark.current.stamp === stamp) return;
    readMark.current = { id, stamp };
    void markConversationRead(id).then(() => load(true));
  }, [uid, id, messages, lastFromOther, conversation, accessible, load]);

  const other = conversation ? otherOf(conversation, uid) : { id: '', name: 'Conversation' };
  const check = validateMessageText(text);
  const composerDisabled = Boolean(restriction) || !accessible || messages === null;
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (composerDisabled || !check.isValid || sending) return;
    setSending(true); setError('');
    try { await sendMessage(id, text); setText(''); void load(true); } catch (err) { setError(describeError(err)); } finally { setSending(false); }
  };

  return (
    <div className="page">
      <ScreenHeader back="#/messages" title={other.name} right={other.id ? <a className="link" href={providerHref(other.id)}>Profile</a> : undefined} />
      {conversation && <a className="faint small" href={serviceHref(conversation.contextServiceId)}>About a service · view listing</a>}
      {error && <ErrorBox message={error} />}
      {messages === null ? <Spinner /> : (
        <div className="chat" aria-live="polite">
          {messages.length === 0 && accessible && <p className="muted small center">Say hello. Keep payment details and passwords out of chat.</p>}
          {messages.map(m => (
            <div key={m.id} className={`bubble ${m.senderId === uid ? 'me' : 'them'}`}>{m.text}<time>{formatDateTime(m.createdAt)}</time></div>
          ))}
          <div ref={end} />
        </div>
      )}
      <form className="composer" onSubmit={send}>
        <input className="input" aria-label="Message" placeholder={restriction ? 'Your account is restricted' : !accessible ? 'This conversation is unavailable' : 'Write a message…'} maxLength={2000} value={text} disabled={composerDisabled} onChange={e => setText(e.target.value)} />
        <button className="send" type="submit" disabled={composerDisabled || !check.isValid || sending} aria-label="Send"><Send size={19} /></button>
      </form>
    </div>
  );
};
