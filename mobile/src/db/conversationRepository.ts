/**
 * Repository abstraction for local serverless conversations (SPEC TASK-082).
 *
 * Composes the TASK-081 entity stores behind one conversation-facing API so
 * feature code neither writes SQL nor manages connections: every method
 * lazily resolves the shared auto-initialized database, and the driver
 * factory is injectable for tests.
 *
 * Deliberate local-mode difference from the server API: appending a message
 * also refreshes the session's `updated_at`, so history listings ordered
 * most-recently-updated-first follow conversation activity.
 */

import { getLocalDatabase } from './database';
import type { SqlDriver } from './driver';
import * as messageStore from './messageStore';
import * as sessionStore from './sessionStore';
import * as summaryStore from './summaryStore';
import type {
  LocalMessage,
  LocalMessageImprovement,
  LocalMessageRole,
  LocalMessageStatus,
  LocalSession,
  LocalSummary,
  NewLocalSession,
} from './types';

/** Attributes accepted when appending one message to a local session. */
export interface NewRepositoryMessage {
  session_id: number;
  role: LocalMessageRole;
  content: string;
  status?: LocalMessageStatus;
}

/** A complete-conversation turn whose session id is assigned atomically. */
export type NewConversationTurn = Omit<NewRepositoryMessage, 'session_id'>;

/** Attributes accepted when persisting one rolling summary. */
export interface NewRepositorySummary {
  session_id: number;
  content: string;
  message_boundary: number;
}

/** Conversation-oriented facade over the local SQLite database. */
export class LocalConversationRepository {
  constructor(private readonly openDb: () => Promise<SqlDriver> = getLocalDatabase) {}

  /** Create a session with sensible defaults; returns the persisted row. */
  async createSession(input: NewLocalSession = {}): Promise<LocalSession> {
    return sessionStore.insertSession(await this.openDb(), input);
  }

  /**
   * Append a message to a session and refresh the session's recency stamp.
   * Unknown sessions fail through the foreign-key constraint.
   */
  async addMessage(input: NewRepositoryMessage): Promise<LocalMessage> {
    const db = await this.openDb();
    const message = await messageStore.insertMessage(db, input);
    await sessionStore.touchSession(db, input.session_id);
    return message;
  }

  /**
   * Persist a complete conversation atomically. A failed turn leaves neither
   * the session nor a partial message list behind.
   */
  async createConversationWithMessages(
    input: NewLocalSession,
    turns: NewConversationTurn[],
  ): Promise<{ session: LocalSession; messages: LocalMessage[] }> {
    const db = await this.openDb();
    return db.transaction(async tx => {
      const created = await sessionStore.insertSession(tx, input);
      const messages: LocalMessage[] = [];
      for (const turn of turns) {
        messages.push(
          await messageStore.appendMessage(tx, {
            session_id: created.id,
            role: turn.role,
            content: turn.content,
            status: turn.status,
          }),
        );
      }
      await sessionStore.touchSession(tx, created.id);
      const session = await sessionStore.getSession(tx, created.id);
      if (!session) {
        throw new Error('createConversationWithMessages: inserted session could not be read back');
      }
      return { session, messages };
    });
  }

  /**
   * Atomically replace one session's messages with a freshly sequenced list.
   * Resolves null without writing when the session does not exist.
   */
  async replaceMessages(
    sessionId: number,
    turns: NewConversationTurn[],
  ): Promise<LocalMessage[] | null> {
    const db = await this.openDb();
    return db.transaction(async tx => {
      if (!(await sessionStore.getSession(tx, sessionId))) {
        return null;
      }

      await messageStore.deleteMessagesForSession(tx, sessionId);
      const messages: LocalMessage[] = [];
      for (const turn of turns) {
        messages.push(
          await messageStore.appendMessage(tx, {
            session_id: sessionId,
            role: turn.role,
            content: turn.content,
            status: turn.status,
          }),
        );
      }
      return messages;
    });
  }

  /** Read one session by id; resolves null when it does not exist. */
  async readSession(sessionId: number): Promise<LocalSession | null> {
    return sessionStore.getSession(await this.openDb(), sessionId);
  }

  /** Messages of one session in chronological order. */
  async listMessages(sessionId: number): Promise<LocalMessage[]> {
    return messageStore.listMessages(await this.openDb(), sessionId);
  }

  /** All sessions, most recently active first. */
  async listSessions(): Promise<LocalSession[]> {
    return sessionStore.listSessions(await this.openDb());
  }

  /** Rename a session and bump its recency stamp. */
  async renameSession(sessionId: number, title: string): Promise<void> {
    return sessionStore.renameSession(await this.openDb(), sessionId, title);
  }

  /**
   * Delete a session together with its messages and summary (cascade).
   * Resolves false when the session did not exist.
   */
  async deleteSession(sessionId: number): Promise<boolean> {
    return sessionStore.deleteSession(await this.openDb(), sessionId);
  }

  /**
   * Insert or overwrite the single rolling summary of a session and return
   * the stored row. Unknown sessions fail through the foreign-key constraint.
   */
  async saveSummary(input: NewRepositorySummary): Promise<LocalSummary> {
    return summaryStore.saveSummary(await this.openDb(), input);
  }

  /**
   * Persist one grammar improvement onto a message row. The improvement of a
   * fixed text never changes, so it is written once and re-served forever —
   * across app restarts, without another provider call.
   */
  async saveMessageImprovement(
    messageId: number,
    improvement: LocalMessageImprovement,
  ): Promise<void> {
    await messageStore.saveMessageImprovement(await this.openDb(), messageId, improvement);
  }
}
