/**
 * Simple structured logger for the Worker service.
 *
 * Same implementation as the API logger — in a real codebase these would
 * be in a shared library, but for demo simplicity we duplicate.
 */

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface LogMeta {
  [key: string]: unknown;
}

const LOG_LEVELS: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

const currentLevel = LOG_LEVELS[process.env.LOG_LEVEL as LogLevel] ?? LOG_LEVELS.info;

function formatLog(level: LogLevel, message: string, meta?: LogMeta): string {
  const timestamp = new Date().toISOString();
  const parts = [
    `[${timestamp}]`,
    `[${level.toUpperCase().padEnd(5)}]`,
    `[worker]`,
    message,
  ];

  if (meta && Object.keys(meta).length > 0) {
    parts.push(JSON.stringify(meta));
  }

  return parts.join(' ');
}

function shouldLog(level: LogLevel): boolean {
  return LOG_LEVELS[level] >= currentLevel;
}

export const logger = {
  debug(message: string, meta?: LogMeta): void {
    if (shouldLog('debug')) {
      console.log(formatLog('debug', message, meta));
    }
  },

  info(message: string, meta?: LogMeta): void {
    if (shouldLog('info')) {
      console.log(formatLog('info', message, meta));
    }
  },

  warn(message: string, meta?: LogMeta): void {
    if (shouldLog('warn')) {
      console.warn(formatLog('warn', message, meta));
    }
  },

  error(message: string, meta?: LogMeta): void {
    if (shouldLog('error')) {
      console.error(formatLog('error', message, meta));
    }
  },
};
