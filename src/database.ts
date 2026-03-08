import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { config } from './config.js';

const dbDir = path.dirname(config.DB_PATH);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const db: InstanceType<typeof Database> = new Database(config.DB_PATH);

db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    direction TEXT NOT NULL CHECK(direction IN ('inbound', 'outbound')),
    body TEXT NOT NULL,
    from_id TEXT,
    to_id TEXT,
    external_id TEXT,
    status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'acknowledged', 'processed', 'failed')),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    processed_at DATETIME
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_ref TEXT UNIQUE,
    title TEXT NOT NULL,
    description TEXT,
    status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'in_progress', 'completed', 'failed', 'blocked')),
    priority TEXT DEFAULT 'normal' CHECK(priority IN ('low', 'normal', 'high', 'critical')),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    completed_at DATETIME
  );

  CREATE TABLE IF NOT EXISTS task_updates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL REFERENCES tasks(id),
    status TEXT NOT NULL,
    message TEXT,
    notified INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_messages_status ON messages(status);
  CREATE INDEX IF NOT EXISTS idx_messages_direction ON messages(direction, status);
  CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
  CREATE INDEX IF NOT EXISTS idx_tasks_ref ON tasks(task_ref);
`);

export function storeInboundMessage(body: string, fromId: string, externalId?: string) {
  const stmt = db.prepare(`
    INSERT INTO messages (direction, body, from_id, external_id, status)
    VALUES ('inbound', ?, ?, ?, 'pending')
  `);
  return stmt.run(body, fromId, externalId || null);
}

export function storeOutboundMessage(body: string, toId: string, externalId?: string) {
  const stmt = db.prepare(`
    INSERT INTO messages (direction, body, to_id, external_id, status)
    VALUES ('outbound', ?, ?, ?, 'processed')
  `);
  return stmt.run(body, toId, externalId || null);
}

export function getPendingInstructions(limit: number = 10) {
  const stmt = db.prepare(`
    SELECT id, body, from_id, created_at
    FROM messages
    WHERE direction = 'inbound' AND status = 'pending'
    ORDER BY created_at ASC
    LIMIT ?
  `);
  return stmt.all(limit);
}

export function acknowledgeInstruction(messageId: number) {
  const stmt = db.prepare(`
    UPDATE messages
    SET status = 'acknowledged', processed_at = CURRENT_TIMESTAMP
    WHERE id = ? AND direction = 'inbound' AND status = 'pending'
  `);
  return stmt.run(messageId);
}

export function acknowledgeAllInstructions() {
  const stmt = db.prepare(`
    UPDATE messages
    SET status = 'acknowledged', processed_at = CURRENT_TIMESTAMP
    WHERE direction = 'inbound' AND status = 'pending'
  `);
  return stmt.run();
}

export function createTask(taskRef: string, title: string, description?: string, priority?: string) {
  const stmt = db.prepare(`
    INSERT INTO tasks (task_ref, title, description, priority)
    VALUES (?, ?, ?, ?)
  `);
  const result = stmt.run(taskRef, title, description || null, priority || 'normal');

  const updateStmt = db.prepare(`
    INSERT INTO task_updates (task_id, status, message)
    VALUES (?, 'pending', 'Task created')
  `);
  updateStmt.run(result.lastInsertRowid);

  return result;
}

export function updateTaskStatus(taskRef: string, status: string, message?: string) {
  const task = db.prepare(`SELECT id FROM tasks WHERE task_ref = ?`).get(taskRef) as any;
  if (!task) return null;

  const stmt = db.prepare(`
    UPDATE tasks
    SET status = ?, updated_at = CURRENT_TIMESTAMP,
        completed_at = ${['completed', 'failed'].includes(status) ? 'CURRENT_TIMESTAMP' : 'NULL'}
    WHERE task_ref = ?
  `);
  stmt.run(status, taskRef);

  const updateStmt = db.prepare(`
    INSERT INTO task_updates (task_id, status, message)
    VALUES (?, ?, ?)
  `);
  updateStmt.run(task.id, status, message || null);

  return { taskId: task.id, taskRef, status };
}

export function getTaskStatus(taskRef: string) {
  const task = db.prepare(`
    SELECT t.*,
           (SELECT COUNT(*) FROM task_updates WHERE task_id = t.id) as update_count
    FROM tasks t
    WHERE t.task_ref = ?
  `).get(taskRef) as any;

  if (!task) return null;

  const updates = db.prepare(`
    SELECT status, message, created_at
    FROM task_updates
    WHERE task_id = ?
    ORDER BY created_at DESC
    LIMIT 5
  `).all(task.id);

  return { ...task, recent_updates: updates };
}

export function getActiveTasks() {
  return db.prepare(`
    SELECT task_ref, title, status, priority, created_at, updated_at
    FROM tasks
    WHERE status NOT IN ('completed', 'failed')
    ORDER BY
      CASE priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
      created_at ASC
  `).all();
}

export function getAllTasks(limit: number = 20) {
  return db.prepare(`
    SELECT task_ref, title, status, priority, created_at, updated_at, completed_at
    FROM tasks
    ORDER BY updated_at DESC
    LIMIT ?
  `).all(limit);
}

export default db;
