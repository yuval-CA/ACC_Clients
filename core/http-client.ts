/**
 * HTTP Client with retry logic and enhanced error handling
 * Base client for all API communications with built-in resilience
 * @module core/http-client
 */

import { 
    NetworkError, 
    TimeoutError, 
    RateLimitError, 
    AuthenticationError,
    normalizeError,
    isRetryableError,
    APSError
} from './errors.js';
import { createLogger, PerformanceLogger } from './logger.js';
import { config } from './config.js';

/**
 * HTTP methods enumeration
 */
export enum HttpMethod {
    GET = 'GET',
    POST = 'POST',
    PUT = 'PUT',
    PATCH = 'PATCH',
    DELETE = 'DELETE',
    HEAD = 'HEAD',
    OPTIONS = 'OPTIONS'
}

/**
 * Progress callback function type
 */
export type ProgressCallback = (progress: {
    loaded: number;
    total: number;
    percentage: number;
}) => void;

/**
 * Request options interface
 */
export interface RequestOptions {
    headers?: Record<string, string>;
    body?: unknown;
    params?: Record<string, string | number | boolean | undefined>;
    timeout?: number;
    retryAttempts?: number;
    retryDelay?: number;
    throwOnError?: boolean;
    signal?: AbortSignal;
    onProgress?: ProgressCallback;
}

/**
 * Response wrapper with enhanced metadata
 */
export class HTTPResponse<T = unknown> {
    public readonly ok: boolean;
    public readonly status: number;
    public readonly statusText: string;
    public readonly headers: Headers;
    public readonly url: string;
    public readonly data: T;
    public readonly duration: number;
    public readonly timestamp: string;

    constructor(response: Response, data: T, duration: number) {
        this.ok = response.ok;
        this.status = response.status;
        this.statusText = response.statusText;
        this.headers = response.headers;
        this.url = response.url;
        this.data = data;
        this.duration = duration;
        this.timestamp = new Date().toISOString();
    }

    /**
     * Checks if response is successful
     */
    public isSuccess(): boolean {
        return this.status >= 200 && this.status < 300;
    }

    /**
     * Gets header value
     */
    public getHeader(name: string): string | null {
        return this.headers.get(name);
    }

    /**
     * Converts response to JSON
     */
    public toJSON(): Record<string, unknown> {
        return {
            ok: this.ok,
            status: this.status,
            statusText: this.statusText,
            data: this.data,
            duration: this.duration,
            timestamp: this.timestamp
        };
    }
}

/**
 * Authentication provider function type
 */
export type AuthProvider = () => Promise<Record<string, string>>;

/**
 * Request interceptor function type
 */
export type RequestInterceptor = (
    config: RequestInit,
    metadata: { requestId: string; attempt: number }
) => Promise<void>;

/**
 * Response interceptor function type
 */
export type ResponseInterceptor<T = unknown> = (
    response: HTTPResponse<T>,
    metadata: { requestId: string; attempt: number }
) => Promise<void>;

/**
 * HTTP client options interface
 */
export interface HTTPClientOptions {
    baseURL?: string;
    defaultHeaders?: Record<string, string>;
    timeout?: number;
    retryAttempts?: number;
    retryDelay?: number;
    authProvider?: AuthProvider;
}

/**
 * Simple rate limiter implementation
 */
export class RateLimiter {
    private maxRequests: number;
    private windowMs: number;
    private requests: number[] = [];

    constructor(maxRequests: number = 10, windowMs: number = 1000) {
        this.maxRequests = maxRequests;
        this.windowMs = windowMs;
    }

    /**
     * Acquires permission to make request
     */
    public async acquire(): Promise<void> {
        if (!config.get<boolean>('features.enableRateLimiting', true)) {
            return;
        }

        const now = Date.now();
        this.requests = this.requests.filter(time => now - time < this.windowMs);

        if (this.requests.length >= this.maxRequests) {
            const oldestRequest = this.requests[0];
            const waitTime = this.windowMs - (now - oldestRequest);
            
            if (waitTime > 0) {
                await new Promise(resolve => setTimeout(resolve, waitTime));
                return this.acquire();
            }
        }

        this.requests.push(now);
    }

    /**
     * Resets rate limiter
     */
    public reset(): void {
        this.requests = [];
    }
}

/**
 * Enhanced HTTP client with retry logic and monitoring
 */
export class HTTPClient {
    private readonly baseURL: string;
    private readonly defaultHeaders: Record<string, string>;
    private readonly timeout: number;
    private readonly retryAttempts: number;
    private readonly retryDelay: number;
    private readonly authProvider?: AuthProvider;
    private readonly logger: ReturnType<typeof createLogger>;
    private readonly perfLogger: PerformanceLogger;
    private readonly requestInterceptors: RequestInterceptor[] = [];
    private readonly responseInterceptors: ResponseInterceptor[] = [];
    private readonly rateLimiter: RateLimiter;

    constructor(options: HTTPClientOptions = {}) {
        this.baseURL = options.baseURL || config.get<string>('endpoints.base', '');
        this.defaultHeaders = {
            'Content-Type': 'application/json',
            'User-Agent': config.get<string>('request.userAgent', 'APS-Client/1.0'),
            ...options.defaultHeaders
        };
        this.timeout = options.timeout || config.get<number>('request.timeout', 30000);
        this.retryAttempts = options.retryAttempts || config.get<number>('request.retryAttempts', 3);
        this.retryDelay = options.retryDelay || config.get<number>('request.retryDelay', 1000);
        this.authProvider = options.authProvider;
        
        this.logger = createLogger('HTTPClient');
        this.perfLogger = new PerformanceLogger(this.logger);
        this.rateLimiter = new RateLimiter();
    }

    /**
     * Makes an HTTP request with retry logic
     */
    public async request<T = unknown>(
        method: HttpMethod,
        url: string,
        options: RequestOptions = {}
    ): Promise<HTTPResponse<T>> {
        const fullUrl = this._buildUrl(url, options.params);
        const requestId = this._generateRequestId();
        
        this.logger.apiRequest(method, fullUrl, {
            requestId,
            params: options.params,
            hasBody: !!options.body
        });

        // Apply rate limiting
        await this.rateLimiter.acquire();

        let lastError: APSError | undefined;
        const maxAttempts = options.retryAttempts ?? this.retryAttempts;
        const baseDelay = options.retryDelay ?? this.retryDelay;

        for (let attempt = 0; attempt <= maxAttempts; attempt++) {
            try {
                const response = await this._executeRequest<T>(
                    method, 
                    fullUrl, 
                    options, 
                    requestId, 
                    attempt
                );
                
                return response;
            } catch (error) {
                lastError = normalizeError(error);
                
                // Don't retry if not retryable or last attempt
                if (!isRetryableError(lastError) || attempt === maxAttempts) {
                    break;
                }

                // Calculate delay with exponential backoff
                const delay = this._calculateRetryDelay(attempt, baseDelay, lastError);
                this.logger.warn(`Request failed, retrying in ${delay}ms`, {
                    requestId,
                    attempt: attempt + 1,
                    maxAttempts,
                    error: lastError.message
                });

                await this._sleep(delay);
            }
        }

        this.logger.error(`Request failed after ${maxAttempts + 1} attempts`, {
            requestId,
            url: fullUrl,
            error: lastError
        });

        throw lastError;
    }

    /**
     * Executes a single request attempt
     */
    private async _executeRequest<T>(
        method: HttpMethod,
        url: string,
        options: RequestOptions,
        requestId: string,
        attempt: number
    ): Promise<HTTPResponse<T>> {
        const startTime = performance.now();
        
        // Build request configuration
        const requestConfig = await this._buildRequestConfig(method, options);
        
        // Apply request interceptors
        for (const interceptor of this.requestInterceptors) {
            await interceptor(requestConfig, { requestId, attempt });
        }

        let response: Response;
        let responseData: T;

        try {
            // Create abort controller for timeout
            const controller = new AbortController();
            const timeoutId = setTimeout(
                () => controller.abort(),
                options.timeout || this.timeout
            );

            // Execute request
            response = await fetch(url, {
                ...requestConfig,
                signal: options.signal || controller.signal
            });

            clearTimeout(timeoutId);

            // Parse response
            responseData = await this._parseResponse<T>(response);

        } catch (error) {
            const duration = performance.now() - startTime;
            
            if (error instanceof Error && error.name === 'AbortError') {
                throw new TimeoutError(
                    `Request timeout after ${options.timeout || this.timeout}ms`,
                    options.timeout || this.timeout
                );
            }
            
            throw new NetworkError(
                error instanceof Error ? error.message : 'Network request failed',
                0,
                { requestId, duration, originalError: error }
            );
        }

        const duration = performance.now() - startTime;
        const httpResponse = new HTTPResponse<T>(response, responseData, duration);

        // Apply response interceptors
        for (const interceptor of this.responseInterceptors) {
            await interceptor(httpResponse, { requestId, attempt });
        }

        this.logger.apiResponse(method, url, response.status, duration);

        // Handle HTTP errors
        if (!response.ok && (options.throwOnError !== false)) {
            this._handleHTTPError(response, responseData, requestId);
        }

        return httpResponse;
    }

    /**
     * Builds request configuration
     */
    private async _buildRequestConfig(
        method: HttpMethod,
        options: RequestOptions
    ): Promise<RequestInit> {
        const headers: Record<string, string> = {
            ...this.defaultHeaders,
            ...options.headers
        };

        // Add authentication if available
        if (this.authProvider) {
            const authHeaders = await this.authProvider();
            Object.assign(headers, authHeaders);
        }

        const config: RequestInit = {
            method,
            headers
        };

        // Add body if present
        if (options.body) {
            if (typeof options.body === 'object' && !(options.body instanceof FormData)) {
                config.body = JSON.stringify(options.body);
            } else {
                config.body = options.body as BodyInit;
                // Remove content-type for FormData (browser sets it)
                if (options.body instanceof FormData) {
                    delete headers['Content-Type'];
                }
            }
        }

        return config;
    }

    /**
     * Parses response based on content type
     */
    private async _parseResponse<T>(response: Response): Promise<T> {
        const contentType = response.headers.get('content-type');

        if (!contentType || response.status === 204) {
            return null as T;
        }

        if (contentType.includes('application/json')) {
            return response.json() as Promise<T>;
        }
        
        if (contentType.includes('text/')) {
            return response.text() as unknown as T;
        }

        if (contentType.includes('image/')) {
            return response.blob() as unknown as T;
        }

        return response.arrayBuffer() as unknown as T;
    }

    /**
     * Handles HTTP error responses
     */
    private _handleHTTPError(response: Response, data: unknown, requestId: string): void {
        const errorMessage = this._extractErrorMessage(data) || response.statusText;
        const errorDetails = { requestId, response: data };

        switch (response.status) {
            case 401:
                throw new AuthenticationError(errorMessage, errorDetails);
            case 429:
                const retryAfter = response.headers.get('retry-after');
                throw new RateLimitError(errorMessage, retryAfter, errorDetails);
            default:
                throw new NetworkError(
                    errorMessage,
                    response.status,
                    errorDetails
                );
        }
    }

    /**
     * Extracts error message from response data
     */
    private _extractErrorMessage(data: unknown): string | null {
        if (!data) return null;
        if (typeof data === 'string') return data;
        
        const obj = data as Record<string, unknown>;
        if (obj.message) return String(obj.message);
        if (obj.error && typeof obj.error === 'object') {
            const error = obj.error as Record<string, unknown>;
            if (error.message) return String(error.message);
        }
        if (Array.isArray(obj.errors) && obj.errors.length > 0) {
            const firstError = obj.errors[0] as Record<string, unknown>;
            if (firstError.message) return String(firstError.message);
        }
        if (obj.developerMessage) return String(obj.developerMessage);
        
        return null;
    }

    /**
     * Builds full URL with query parameters
     */
    private _buildUrl(url: string, params?: Record<string, string | number | boolean | undefined>): string {
        const fullUrl = url.startsWith('http') ? url : `${this.baseURL}${url}`;
        
        if (!params || Object.keys(params).length === 0) {
            return fullUrl;
        }

        const urlObj = new URL(fullUrl);
        Object.entries(params).forEach(([key, value]) => {
            if (value !== undefined && value !== null) {
                urlObj.searchParams.append(key, String(value));
            }
        });

        return urlObj.toString();
    }

    /**
     * Calculates retry delay with exponential backoff
     */
    private _calculateRetryDelay(attempt: number, baseDelay: number, error: APSError): number {
        // Use retry-after header if available
        if (error instanceof RateLimitError && error.retryAfter) {
            const retryAfter = typeof error.retryAfter === 'string' 
                ? parseInt(error.retryAfter, 10) 
                : error.retryAfter;
            if (!isNaN(retryAfter)) {
                return retryAfter * 1000;
            }
        }

        // Exponential backoff with jitter
        const exponentialDelay = baseDelay * Math.pow(2, attempt);
        const jitter = Math.random() * 1000;
        const maxDelay = config.get<number>('request.maxRetryDelay', 30000);
        
        return Math.min(exponentialDelay + jitter, maxDelay);
    }

    /**
     * Generates unique request ID
     */
    private _generateRequestId(): string {
        return `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }

    /**
     * Sleep utility
     */
    private _sleep(ms: number): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    /**
     * GET request helper
     */
    public async get<T = unknown>(url: string, options: RequestOptions = {}): Promise<HTTPResponse<T>> {
        return this.request<T>(HttpMethod.GET, url, options);
    }

    /**
     * POST request helper
     */
    public async post<T = unknown>(url: string, body?: unknown, options: RequestOptions = {}): Promise<HTTPResponse<T>> {
        return this.request<T>(HttpMethod.POST, url, { ...options, body });
    }

    /**
     * PUT request helper
     */
    public async put<T = unknown>(url: string, body?: unknown, options: RequestOptions = {}): Promise<HTTPResponse<T>> {
        return this.request<T>(HttpMethod.PUT, url, { ...options, body });
    }

    /**
     * PATCH request helper
     */
    public async patch<T = unknown>(url: string, body?: unknown, options: RequestOptions = {}): Promise<HTTPResponse<T>> {
        return this.request<T>(HttpMethod.PATCH, url, { ...options, body });
    }

    /**
     * DELETE request helper
     */
    public async delete<T = unknown>(url: string, options: RequestOptions = {}): Promise<HTTPResponse<T>> {
        return this.request<T>(HttpMethod.DELETE, url, options);
    }

    /**
     * Adds request interceptor
     */
    public addRequestInterceptor(interceptor: RequestInterceptor): void {
        this.requestInterceptors.push(interceptor);
    }

    /**
     * Adds response interceptor
     */
    public addResponseInterceptor<T = unknown>(interceptor: ResponseInterceptor<T>): void {
        this.responseInterceptors.push(interceptor as ResponseInterceptor);
    }
}

/**
 * Creates an HTTP client instance
 */
export function createHTTPClient(options?: HTTPClientOptions): HTTPClient {
    return new HTTPClient(options);
}

// Default export
export default {
    HTTPClient,
    HTTPResponse,
    HttpMethod,
    createHTTPClient,
    RateLimiter
};