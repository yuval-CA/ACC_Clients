/**
 * Custom Error Classes for APS/ACC API Client
 * Provides structured error handling for better debugging and error recovery
 * @module core/errors
 */

/**
 * Error details interface
 */
export interface ErrorDetails {
    [key: string]: unknown;
    originalError?: Error | unknown;
    field?: string | null;
    resourceType?: string | null;
    resourceId?: string | null;
    retryAfter?: string | number | null;
    timeout?: number | null;
    errorCode?: string | null;
    configKey?: string | null;
}

/**
 * Base error class for all APS/ACC API errors
 */
export class APSError extends Error {
    public readonly code: string;
    public readonly statusCode: number;
    public readonly details: ErrorDetails;
    public readonly timestamp: string;

    constructor(
        message: string,
        code: string = 'APS_ERROR',
        statusCode: number = 500,
        details: ErrorDetails = {}
    ) {
        super(message);
        this.name = 'APSError';
        this.code = code;
        this.statusCode = statusCode;
        this.details = details;
        this.timestamp = new Date().toISOString();
        
        // Maintains proper stack trace
        if (Error.captureStackTrace) {
            Error.captureStackTrace(this, this.constructor);
        }
    }

    /**
     * Converts error to JSON format
     */
    public toJSON(): Record<string, unknown> {
        return {
            name: this.name,
            message: this.message,
            code: this.code,
            statusCode: this.statusCode,
            details: this.details,
            timestamp: this.timestamp,
            stack: this.stack
        };
    }
}

/**
 * Authentication error - thrown when authentication fails
 */
export class AuthenticationError extends APSError {
    constructor(message: string, details: ErrorDetails = {}) {
        super(message, 'AUTH_ERROR', 401, details);
        this.name = 'AuthenticationError';
    }
}

/**
 * Authorization error - thrown when user lacks permissions
 */
export class AuthorizationError extends APSError {
    constructor(message: string, details: ErrorDetails = {}) {
        super(message, 'AUTHZ_ERROR', 403, details);
        this.name = 'AuthorizationError';
    }
}

/**
 * Validation error - thrown when input validation fails
 */
export class ValidationError extends APSError {
    public readonly field: string | null;

    constructor(message: string, field: string | null = null, details: ErrorDetails = {}) {
        super(message, 'VALIDATION_ERROR', 400, { field, ...details });
        this.name = 'ValidationError';
        this.field = field;
    }
}

/**
 * Network error - thrown when network requests fail
 */
export class NetworkError extends APSError {
    constructor(message: string, statusCode: number = 0, details: ErrorDetails = {}) {
        super(message, 'NETWORK_ERROR', statusCode, details);
        this.name = 'NetworkError';
    }
}

/**
 * Rate limit error - thrown when API rate limits are exceeded
 */
export class RateLimitError extends APSError {
    public readonly retryAfter: string | number | null;

    constructor(message: string, retryAfter: string | number | null = null, details: ErrorDetails = {}) {
        super(message, 'RATE_LIMIT_ERROR', 429, { retryAfter, ...details });
        this.name = 'RateLimitError';
        this.retryAfter = retryAfter;
    }
}

/**
 * Timeout error - thrown when operations exceed time limits
 */
export class TimeoutError extends APSError {
    public readonly timeout: number | null;

    constructor(message: string, timeout: number | null = null, details: ErrorDetails = {}) {
        super(message, 'TIMEOUT_ERROR', 408, { timeout, ...details });
        this.name = 'TimeoutError';
        this.timeout = timeout;
    }
}

/**
 * Resource not found error
 */
export class NotFoundError extends APSError {
    constructor(
        message: string,
        resourceType: string | null = null,
        resourceId: string | null = null,
        details: ErrorDetails = {}
    ) {
        super(message, 'NOT_FOUND_ERROR', 404, { resourceType, resourceId, ...details });
        this.name = 'NotFoundError';
    }
}

/**
 * Translation error - thrown when model translation fails
 */
export class TranslationError extends APSError {
    public readonly translationStatus: string | null;

    constructor(message: string, status: string | null = null, details: ErrorDetails = {}) {
        super(message, 'TRANSLATION_ERROR', 500, { status, ...details });
        this.name = 'TranslationError';
        this.translationStatus = status;
    }
}

/**
 * Viewer error - thrown when viewer operations fail
 */
export class ViewerError extends APSError {
    public readonly errorCode: string | null;

    constructor(message: string, errorCode: string | null = null, details: ErrorDetails = {}) {
        super(message, 'VIEWER_ERROR', 500, { errorCode, ...details });
        this.name = 'ViewerError';
        this.errorCode = errorCode;
    }
}

/**
 * Configuration error - thrown when configuration is invalid
 */
export class ConfigurationError extends APSError {
    constructor(message: string, configKey: string | null = null, details: ErrorDetails = {}) {
        super(message, 'CONFIG_ERROR', 500, { configKey, ...details });
        this.name = 'ConfigurationError';
    }
}

/**
 * Error with status information
 */
interface ErrorWithStatus {
    status?: number;
    statusCode?: number;
    statusText?: string;
    message?: string;
    retryAfter?: string | number;
}

/**
 * Error handler utility to process and normalize errors
 */
export function normalizeError(error: unknown): APSError {
    // If already an APSError, return as-is
    if (error instanceof APSError) {
        return error;
    }

    // Handle fetch/network errors
    if (error instanceof TypeError && error.message.includes('fetch')) {
        return new NetworkError(error.message, 0, { originalError: error });
    }

    // Handle standard errors with status codes
    if (error && typeof error === 'object' && 'status' in error) {
        const errorWithStatus = error as ErrorWithStatus;
        const statusCode = errorWithStatus.status || errorWithStatus.statusCode || 500;
        const message = errorWithStatus.message || errorWithStatus.statusText || 'Request failed';
        
        switch (statusCode) {
            case 401:
                return new AuthenticationError(message, { originalError: error });
            case 403:
                return new AuthorizationError(message, { originalError: error });
            case 404:
                return new NotFoundError(message, null, null, { originalError: error });
            case 429:
                return new RateLimitError(message, errorWithStatus.retryAfter || null, { originalError: error });
            default:
                return new NetworkError(message, statusCode, { originalError: error });
        }
    }

    // Handle string errors
    if (typeof error === 'string') {
        return new APSError(error);
    }

    // Handle Error instances
    if (error instanceof Error) {
        return new APSError(
            error.message || 'An unknown error occurred',
            'UNKNOWN_ERROR',
            500,
            { originalError: error }
        );
    }

    // Handle unknown errors
    return new APSError(
        'An unknown error occurred',
        'UNKNOWN_ERROR',
        500,
        { originalError: error }
    );
}

/**
 * Checks if error is retryable
 */
export function isRetryableError(error: Error): boolean {
    if (error instanceof NetworkError) {
        // Retry on network errors except client errors (4xx)
        return error.statusCode === 0 || error.statusCode >= 500;
    }
    if (error instanceof RateLimitError) {
        return true;
    }
    if (error instanceof TimeoutError) {
        return true;
    }
    return false;
}

// Default export
export default {
    APSError,
    AuthenticationError,
    AuthorizationError,
    ValidationError,
    NetworkError,
    RateLimitError,
    TimeoutError,
    NotFoundError,
    TranslationError,
    ViewerError,
    ConfigurationError,
    normalizeError,
    isRetryableError
};