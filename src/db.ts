import Database from 'better-sqlite3';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export interface Session {
  id: string;
  created_at: number;
  updated_at: number;
  summary?: string;
  prompt_tokens: number;
  completion_tokens: number;
}

export interface Message {
  id?: number;
  session_id: string;
  role: string;
  content: string; // JSON
  msg_type?: string; // text | tool_use | tool_result | thinking
  created_at: number;
}

export interface FileChange {
  id?: number;
  session_id: string;
  file_path: string;
  original: string;
  new_content: string;
  created_at: number;
}

const GLOBAL_DB_DIR = path.join(os.homedir(), '.local', 'share', 'hoton');

let _db: Database.Database | null = null;

export function getDb(dbPath?: string): Database.Database {
  if (_db) return _db;
  // Check project-local first: <cwd>/.hoton/sessions.db
  const localPath = path.join(process.cwd(), '.hoton', 'sessions.db');
  const p = dbPath ?? (fs.existsSync(path.join(process.cwd(), '.hoton'))
    ? localPath
    : path.join(GLOBAL_DB_DIR, 'sessions.db'));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  _db = new Database(p);
  initDb(_db);
  return _db;
}

function initDb(db: Database.Database): void {
  // Performance & integrity pragmas
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      summary TEXT,
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      completion_tokens INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      msg_type TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS file_changes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      file_path TEXT NOT NULL,
      original TEXT NOT NULL,
      new_content TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE(session_id, file_path)
    );

    CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id);
    CREATE INDEX IF NOT EXISTS idx_file_changes_session ON file_changes(session_id);
  `);

  // Migrations for existing databases (safe to run repeatedly)
  const migrate = (sql: string) => { try { db.exec(sql); } catch { /* column/index already exists */ } };
  migrate('ALTER TABLE sessions ADD COLUMN prompt_tokens INTEGER NOT NULL DEFAULT 0');
  migrate('ALTER TABLE sessions ADD COLUMN completion_tokens INTEGER NOT NULL DEFAULT 0');
  migrate('ALTER TABLE messages ADD COLUMN msg_type TEXT');
  migrate('CREATE UNIQUE INDEX IF NOT EXISTS idx_file_changes_unique ON file_changes(session_id, file_path)');
}

export function createSession(db: Database.Database, id: string): Session {
  const now = Date.now();
  const session: Session = { id, created_at: now, updated_at: now, prompt_tokens: 0, completion_tokens: 0 };
  db.prepare('INSERT INTO sessions (id, created_at, updated_at, prompt_tokens, completion_tokens) VALUES (?, ?, ?, 0, 0)').run(id, now, now);
  return session;
}

export function getSession(db: Database.Database, id: string): Session | null {
  return db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as Session | null;
}

export function sessionExists(db: Database.Database, id: string): boolean {
  return !!db.prepare('SELECT 1 FROM sessions WHERE id = ?').get(id);
}

export function listSessions(db: Database.Database): Session[] {
  return db.prepare('SELECT * FROM sessions ORDER BY updated_at DESC').all() as Session[];
}

export function deleteSession(db: Database.Database, id: string): void {
  // CASCADE handles messages + file_changes if foreign_keys=ON
  db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
}

export function updateSessionSummary(db: Database.Database, id: string, summary: string): void {
  db.prepare('UPDATE sessions SET summary = ?, updated_at = ? WHERE id = ?').run(summary, Date.now(), id);
}

export function updateSessionTokens(db: Database.Database, id: string, promptTokens: number, completionTokens: number): void {
  db.prepare(
    'UPDATE sessions SET prompt_tokens = prompt_tokens + ?, completion_tokens = completion_tokens + ?, updated_at = ? WHERE id = ?'
  ).run(promptTokens, completionTokens, Date.now(), id);
}

export function touchSession(db: Database.Database, id: string): void {
  db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(Date.now(), id);
}

export function addMessage(db: Database.Database, msg: Omit<Message, 'id'>): void {
  db.prepare(
    'INSERT INTO messages (session_id, role, content, msg_type, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(msg.session_id, msg.role, msg.content, msg.msg_type ?? null, msg.created_at);
}

export function getMessages(db: Database.Database, sessionId: string): Message[] {
  return db.prepare('SELECT * FROM messages WHERE session_id = ? ORDER BY id ASC').all(sessionId) as Message[];
}

/** Remove all messages for a session (used after summarization to replace with a compact summary). */
export function clearMessages(db: Database.Database, sessionId: string): void {
  db.prepare('DELETE FROM messages WHERE session_id = ?').run(sessionId);
}

export function addFileChange(db: Database.Database, change: Omit<FileChange, 'id'>): void {
  // Upsert: keep original from first write, always update new_content
  db.prepare(`
    INSERT INTO file_changes (session_id, file_path, original, new_content, created_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(session_id, file_path) DO UPDATE SET new_content = excluded.new_content, created_at = excluded.created_at
  `).run(change.session_id, change.file_path, change.original, change.new_content, change.created_at);
}
