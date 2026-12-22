// The chat of an online table: a button for the top bar and the panel it opens. The panel is not
// a pop-up: the game goes on beside it. While it is closed, a new message shows for a moment.

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MAX_CHAT_LENGTH, type ChatLine } from "../../shared/room";

const PREVIEW_FOR = 5000;

export function Chat({ small, lines, me, open, setOpen, seen, onSeen, onSay }: {
  /** The size of the other buttons in the bar. */
  small: boolean;
  lines: ChatLine[];
  me: string;
  open: boolean;
  setOpen: (open: boolean) => void;
  seen: number;
  onSeen: (n: number) => void;
  onSay: (text: string) => void;
}) {
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<ChatLine | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const newest = lines.at(-1);
  const last = newest?.n ?? 0;
  const shown = useRef(last);
  const unread = open ? 0 : lines.filter((l) => l.n > seen && l.name !== me).length;

  useEffect(() => {
    if (!open) return;
    onSeen(last);
    list.current?.scrollTo(0, list.current.scrollHeight);
  }, [open, last]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (open) field.current?.focus();
  }, [open]);

  useEffect(() => {
    const fresh = last > shown.current;
    shown.current = last;
    if (open || !fresh || !newest || newest.name === me) return setPreview(null);
    setPreview(newest);
    const t = setTimeout(() => setPreview(null), PREVIEW_FOR);
    return () => clearTimeout(t);
  }, [last, open]); // eslint-disable-line react-hooks/exhaustive-deps

  const say = () => {
    if (!text.trim()) return;
    onSay(text);
    setText("");
    field.current?.focus();
  };

  return (
    <>
      <button className={`btn ghost ${small ? "small" : ""} chat-button ${unread ? "unread" : ""}`} aria-expanded={open} onClick={() => setOpen(!open)}>
        Chat{unread ? <span className="chat-count">{unread}</span> : null}
      </button>
      {createPortal(
        open ? (
          <section
            className="chat-panel"
            aria-label="Chat"
            onKeyDown={(e) => {
              // The table's own keys stay out of it.
              e.stopPropagation();
              if (e.key === "Escape") setOpen(false);
            }}
          >
            <header>
              <h2>Chat</h2>
              <button className="btn ghost small" onClick={() => setOpen(false)}>Close</button>
            </header>
            <div className="chat-lines" ref={list} role="log">
              {lines.length === 0 ? <p className="chat-empty">No messages yet. Everyone at the table sees what you write.</p> : null}
              {lines.map((l) => (
                <p key={l.n} className={l.name === me ? "mine" : ""}><b>{l.name}</b> {l.text}</p>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                say();
              }}
            >
              <input ref={field} value={text} onChange={(e) => setText(e.target.value)} maxLength={MAX_CHAT_LENGTH} placeholder="Write a message" aria-label="Message" autoComplete="off" enterKeyHint="send" />
              <button className="btn primary" type="submit" onMouseDown={(e) => e.preventDefault()}>Send</button>
            </form>
          </section>
        ) : preview ? (
          <div className="chat-preview" role="status"><b>{preview.name}</b> {preview.text}</div>
        ) : null,
        document.body,
      )}
    </>
  );
}
