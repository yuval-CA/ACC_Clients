/**
 * Centralized Logging System for APS/ACC API Client
 * Provides structured logging with different levels and output formats
 * @module core/logger
 */

/**
 * Log levels enumeration
 */
export enum LogLevel {
    ERROR = 0,
    WARN = 1,
    INFO = 2,
    DEBUG = 3,
    TRACE = 4
}

/**
 * Logger configuration interface
 */
export interface LoggerConfig {
    level?: LogLevel;
    enabled?: boolean;
    includeTimestamp?: boolean;
    includeStackTrace?: boolean;
    customHandler?: (entry: LogEntry) => void;
    prefix?: string;
}

/**
 * Log entry interface
 */
export interface LogEntry {
    level: string;
    context: string;
    message: string;
    data: Record<string, unknown>;
    timestamp?: string;
}

/**
 * Logger class for structured logging
 */
export class Logger {
    private readonly context: string;
    private readonly config: Required<Omit<LoggerConfig, 'customHandler'>> & Pick<LoggerConfig, 'customHandler'>;
    private logHistory: LogEntry[] = [];
    private readonly maxHistorySize: number = 1000;

    constructor(context: string = 'APS', config: LoggerConfig = {}) {
        this.context = context;
        this.config = {
            level: config.level ?? LogLevel.INFO,
            enabled: config.enabled ?? true,
            includeTimestamp: config.includeTimestamp ?? true,
            includeStackTrace: config.includeStackTrace ?? false,
            customHandler: config.customHandler,
            prefix: config.prefix ?? ''
        };
    }

    /**
     * Formats log message with metadata
     */
    private _formatMessage(level: string, message: string, data: Record<string, unknown> = {}): LogEntry {
        const entry: LogEntry = {
            level,
            context: this.context,
            message,
            data
        };

        if (this.config.includeTimestamp) {
            entry.timestamp = new Date().toISOString();
        }

        // Add to history
        this.logHistory.push(entry);
        if (this.logHistory.length > this.maxHistorySize) {
            this.logHistory.shift();
        }

        return entry;
    }

    /**
     * Outputs log message
     */
    private _output(level: string, message: string, data: Record<string, unknown> = {}): void {
        if (!this.config.enabled) return;

        const levelValue = LogLevel[level.toUpperCase() as keyof typeof LogLevel];
        if (levelValue > this.config.level) return;

        const entry = this._formatMessage(level, message, data);

        // Use custom handler if provided
        if (this.config.customHandler) {
            this.config.customHandler(entry);
            return;
        }

        // Format console output
        const prefix = this.config.prefix ? `${this.config.prefix} ` : '';
        const timestamp = this.config.includeTimestamp && entry.timestamp ? `[${entry.timestamp}] ` : '';
        const contextStr = `[${this.context}]`;
        const levelStr = `[${level}]`;
        
        const consoleMessage = `${prefix}${timestamp}${contextStr} ${levelStr} ${message}`;

        // Output to console with appropriate method
        switch (level.toUpperCase()) {
            case 'ERROR':
                console.error(consoleMessage, data);
                if (this.config.includeStackTrace && data.error) {
                    const error = data.error as Error;
                    console.error(error.stack || error);
                }
                break;
            case 'WARN':
                console.warn(consoleMessage, data);
                break;
            case 'DEBUG':
            case 'TRACE':
                console.debug(consoleMessage, data);
                break;
            default:
                console.log(consoleMessage, data);
        }
    }

    /**
     * Logs error message
     */
    public error(message: string, error: Error | Record<string, unknown> | null = null): void {
        const data = error instanceof Error ? {
            error: {
                name: error.name,
                message: error.message,
                stack: error.stack,
                ...error
            }
        } : error || {};
        
        this._output('ERROR', message, data);
    }

    /**
     * Logs warning message
     */
    public warn(message: string, data: Record<string, unknown> = {}): void {
        this._output('WARN', message, data);
    }

    /**
     * Logs info message
     */
    public info(message: string, data: Record<string, unknown> = {}): void {
        this._output('INFO', message, data);
    }

    /**
     * Logs debug message
     */
    public debug(message: string, data: Record<string, unknown> = {}): void {
        this._output('DEBUG', message, data);
    }

    /**
     * Logs trace message
     */
    public trace(message: string, data: Record<string, unknown> = {}): void {
        this._output('TRACE', message, data);
    }

    /**
     * Logs method entry
     */
    public methodEntry(methodName: string, params: Record<string, unknown> = {}): void {
        this.trace(`Entering ${methodName}`, { params });
    }

    /**
     * Logs method exit
     */
    public methodExit(methodName: string, result?: unknown): void {
        this.trace(`Exiting ${methodName}`, { result });
    }

    /**
     * Logs API request
     */
    public apiRequest(method: string, url: string, options: Record<string, unknown> = {}): void {
        this.debug(`API Request: ${method} ${url}`, options);
    }

    /**
     * Logs API response
     */
    public apiResponse(method: string, url: string, status: number, duration: number | null = null): void {
        const message = `API Response: ${method} ${url} - ${status}`;
        const data: Record<string, unknown> = duration ? { duration: `${duration}ms` } : {};
        
        if (status >= 400) {
            this.error(message, data);
        } else if (status >= 300) {
            this.warn(message, data);
        } else {
            this.debug(message, data);
        }
    }

    /**
     * Creates a child logger with new context
     */
    public child(childContext: string): Logger {
        return new Logger(
            `${this.context}:${childContext}`,
            this.config
        );
    }

    /**
     * Sets log level
     */
    public setLevel(level: LogLevel): void {
        this.config.level = level;
    }

    /**
     * Enables/disables logging
     */
    public setEnabled(enabled: boolean): void {
        this.config.enabled = enabled;
    }

    /**
     * Gets log history
     */
    public getHistory(limit?: number): LogEntry[] {
        if (limit) {
            return this.logHistory.slice(-limit);
        }
        return [...this.logHistory];
    }

    /**
     * Clears log history
     */
    public clearHistory(): void {
        this.logHistory = [];
    }

    /**
     * Exports log history to JSON
     */
    public exportHistory(): string {
        return JSON.stringify(this.logHistory, null, 2);
    }
}

/**
 * Global logger instance
 */
export const globalLogger = new Logger('APS-Global');

/**
 * Creates a new logger instance
 */
export function createLogger(context: string, config?: LoggerConfig): Logger {
    return new Logger(context, config);
}

/**
 * Timer metadata interface
 */
interface TimerMetadata {
    startTime: number;
    metadata: Record<string, unknown>;
}

/**
 * Performance logger for tracking operation durations
 */
export class PerformanceLogger {
    private readonly logger: Logger;
    private readonly timers = new Map<string, TimerMetadata>();

    constructor(logger: Logger) {
        this.logger = logger;
    }

    /**
     * Starts a timer
     */
    public start(label: string, metadata: Record<string, unknown> = {}): void {
        this.timers.set(label, {
            startTime: performance.now(),
            metadata
        });
        this.logger.debug(`Performance timer started: ${label}`, metadata);
    }

    /**
     * Ends a timer and logs duration
     */
    public end(label: string, metadata: Record<string, unknown> = {}): number {
        const timer = this.timers.get(label);
        if (!timer) {
            this.logger.warn(`Performance timer not found: ${label}`);
            return 0;
        }

        const duration = performance.now() - timer.startTime;
        this.timers.delete(label);

        this.logger.info(`Performance: ${label}`, {
            duration: `${duration.toFixed(2)}ms`,
            ...timer.metadata,
            ...metadata
        });

        return duration;
    }

    /**
     * Measures async function execution time
     */
    public async measure<T>(
        label: string,
        fn: () => Promise<T>,
        metadata: Record<string, unknown> = {}
    ): Promise<T> {
        this.start(label, metadata);
        try {
            const result = await fn();
            this.end(label, { success: true });
            return result;
        } catch (error) {
            this.end(label, { 
                success: false, 
                error: error instanceof Error ? error.message : String(error) 
            });
            throw error;
        }
    }
}

// Default export
export default {
    Logger,
    LogLevel,
    globalLogger,
    createLogger,
    PerformanceLogger
};