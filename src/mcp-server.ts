import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { sendMessage, sendTaskNotification } from './telegram-client.js';
import {
  getPendingInstructions,
  acknowledgeInstruction,
  acknowledgeAllInstructions,
  createTask,
  updateTaskStatus,
  getTaskStatus,
  getActiveTasks,
  getAllTasks,
} from './database.js';

const server = new McpServer({
  name: 'telegram-pm',
  version: '1.0.0',
});

server.tool(
  'send_message',
  'Send a Telegram message to the PM (Ovidiu). Use for status updates, questions, or notifications.',
  {
    message: z.string().describe('The message text to send via Telegram'),
  },
  async ({ message }) => {
    const result = await sendMessage(message);
    return {
      content: [
        {
          type: 'text',
          text: result.success
            ? `✅ Message sent (ID: ${result.messageId})`
            : `❌ Failed to send: ${result.error}`,
        },
      ],
    };
  }
);

server.tool(
  'get_instructions',
  'Check for pending Telegram messages/instructions from the PM. Returns unprocessed inbound messages.',
  {
    limit: z.number().optional().default(10).describe('Max number of instructions to fetch'),
  },
  async ({ limit }) => {
    const instructions = getPendingInstructions(limit);

    if (instructions.length === 0) {
      return {
        content: [{ type: 'text', text: '📭 No pending instructions.' }],
      };
    }

    const formatted = (instructions as any[])
      .map((msg) => `[#${msg.id}] (${msg.created_at})\n${msg.body}`)
      .join('\n\n---\n\n');

    return {
      content: [
        {
          type: 'text',
          text: `📬 ${instructions.length} pending instruction(s):\n\n${formatted}`,
        },
      ],
    };
  }
);

server.tool(
  'acknowledge_instruction',
  'Mark a specific instruction as acknowledged/processed. Use the message ID from get_instructions.',
  {
    message_id: z.number().describe('The message ID to acknowledge'),
  },
  async ({ message_id }) => {
    const result = acknowledgeInstruction(message_id);
    return {
      content: [
        {
          type: 'text',
          text:
            result.changes > 0
              ? `✅ Instruction #${message_id} acknowledged.`
              : `⚠️ Instruction #${message_id} not found or already processed.`,
        },
      ],
    };
  }
);

server.tool(
  'acknowledge_all_instructions',
  'Mark ALL pending instructions as acknowledged. Use after processing a batch.',
  {},
  async () => {
    const result = acknowledgeAllInstructions();
    return {
      content: [
        {
          type: 'text',
          text: `✅ Acknowledged ${result.changes} instruction(s).`,
        },
      ],
    };
  }
);

server.tool(
  'create_task',
  'Create a new tracked task. Use task_ref as a short identifier (e.g., "AUTH-42", "BUG-7").',
  {
    task_ref: z.string().describe('Short task reference/ID (e.g., "AUTH-42")'),
    title: z.string().describe('Task title'),
    description: z.string().optional().describe('Task description'),
    priority: z.enum(['low', 'normal', 'high', 'critical']).optional().default('normal'),
    notify: z.boolean().optional().default(true).describe('Send Telegram notification about the new task'),
  },
  async ({ task_ref, title, description, priority, notify }) => {
    try {
      createTask(task_ref, title, description, priority);

      if (notify) {
        await sendTaskNotification(task_ref, title, 'pending', description);
      }

      return {
        content: [
          {
            type: 'text',
            text: `📋 Task ${task_ref} created: "${title}" (${priority} priority)${notify ? ' — PM notified.' : ''}`,
          },
        ],
      };
    } catch (error: any) {
      return {
        content: [{ type: 'text', text: `❌ Failed to create task: ${error.message}` }],
      };
    }
  }
);

server.tool(
  'update_task_status',
  'Update a task status and optionally notify the PM via Telegram.',
  {
    task_ref: z.string().describe('Task reference/ID'),
    status: z.enum(['pending', 'in_progress', 'completed', 'failed', 'blocked']),
    message: z.string().optional().describe('Status update message/details'),
    notify: z.boolean().optional().default(true).describe('Send Telegram notification'),
  },
  async ({ task_ref, status, message, notify }) => {
    const result = updateTaskStatus(task_ref, status, message);

    if (!result) {
      return {
        content: [{ type: 'text', text: `⚠️ Task ${task_ref} not found.` }],
      };
    }

    if (notify) {
      const task = getTaskStatus(task_ref) as any;
      await sendTaskNotification(task_ref, task.title, status, message);
    }

    return {
      content: [
        {
          type: 'text',
          text: `✅ Task ${task_ref} updated to "${status}"${notify ? ' — PM notified.' : ''}`,
        },
      ],
    };
  }
);

server.tool(
  'get_task_status',
  'Get the current status and history of a specific task.',
  {
    task_ref: z.string().describe('Task reference/ID to look up'),
  },
  async ({ task_ref }) => {
    const task = getTaskStatus(task_ref);

    if (!task) {
      return {
        content: [{ type: 'text', text: `⚠️ Task "${task_ref}" not found.` }],
      };
    }

    const t = task as any;
    const updates = (t.recent_updates as any[])
      .map((u: any) => `  ${u.created_at}: ${u.status}${u.message ? ` — ${u.message}` : ''}`)
      .join('\n');

    return {
      content: [
        {
          type: 'text',
          text: [
            `📋 Task: ${t.task_ref} — ${t.title}`,
            `Status: ${t.status} | Priority: ${t.priority}`,
            `Created: ${t.created_at}`,
            t.completed_at ? `Completed: ${t.completed_at}` : null,
            `\nRecent updates:\n${updates}`,
          ]
            .filter(Boolean)
            .join('\n'),
        },
      ],
    };
  }
);

server.tool(
  'list_active_tasks',
  'List all active (non-completed, non-failed) tasks.',
  {},
  async () => {
    const tasks = getActiveTasks() as any[];

    if (tasks.length === 0) {
      return {
        content: [{ type: 'text', text: '📭 No active tasks.' }],
      };
    }

    const formatted = tasks
      .map((t) => `[${t.task_ref}] ${t.title} — ${t.status} (${t.priority})`)
      .join('\n');

    return {
      content: [
        {
          type: 'text',
          text: `📋 ${tasks.length} active task(s):\n\n${formatted}`,
        },
      ],
    };
  }
);

server.tool(
  'list_all_tasks',
  'List all tasks including completed ones.',
  {
    limit: z.number().optional().default(20),
  },
  async ({ limit }) => {
    const tasks = getAllTasks(limit) as any[];

    if (tasks.length === 0) {
      return { content: [{ type: 'text', text: '📭 No tasks found.' }] };
    }

    const formatted = tasks
      .map((t) => `[${t.task_ref}] ${t.title} — ${t.status} (${t.priority}) updated: ${t.updated_at}`)
      .join('\n');

    return {
      content: [
        {
          type: 'text',
          text: `📋 ${tasks.length} task(s):\n\n${formatted}`,
        },
      ],
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('🚀 Telegram PM MCP server running on stdio');
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
