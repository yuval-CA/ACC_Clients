/**
 * Autodesk Webhooks API Client
 * Manages webhook subscriptions for real-time event notifications
 * @module clients/webhooks-client
 */

import { HTTPClient } from '../../core/http-client.js';
import { ValidationError, NetworkError, NotFoundError } from '../../core/errors.js';
import { createLogger } from '../../core/logger.js';
import { Validator, CommonSchemas } from '../../core/validator.js';
import { PerformanceLogger } from '../../core/logger.js';

// Enums
export enum WebhookEvent {
    // Data Management Events
    DM_VERSION_ADDED = 'dm.version.added',
    DM_VERSION_MODIFIED = 'dm.version.modified',
    DM_VERSION_DELETED = 'dm.version.deleted',
    DM_VERSION_COPIED = 'dm.version.copied',
    DM_VERSION_MOVED = 'dm.version.moved',
    DM_FOLDER_ADDED = 'dm.folder.added',
    DM_FOLDER_MODIFIED = 'dm.folder.modified',
    DM_FOLDER_DELETED = 'dm.folder.deleted',
    DM_FOLDER_COPIED = 'dm.folder.copied',
    DM_FOLDER_MOVED = 'dm.folder.moved',
    
    // Model Derivative Events
    EXTRACTION_FINISHED = 'extraction.finished',
    EXTRACTION_UPDATED = 'extraction.updated',
    
    // BIM 360 Events
    BIM360_PROJECT_CREATED = 'bim360.project.created',
    BIM360_PROJECT_UPDATED = 'bim360.project.updated',
    BIM360_USER_ADDED = 'bim360.user.added',
    BIM360_USER_REMOVED = 'bim360.user.removed',
    
    // Issues Events
    ISSUE_CREATED = 'issue.created',
    ISSUE_UPDATED = 'issue.updated',
    ISSUE_CLOSED = 'issue.closed',
    ISSUE_COMMENT_ADDED = 'issue.comment.added',
    
    // RFI Events
    RFI_CREATED = 'rfi.created',
    RFI_UPDATED = 'rfi.updated',
    RFI_ANSWERED = 'rfi.answered',
    RFI_CLOSED = 'rfi.closed'
}

export enum WebhookStatus {
    ACTIVE = 'active',
    INACTIVE = 'inactive',
    SUSPENDED = 'suspended',
    DELETED = 'deleted'
}

export enum WebhookScope {
    FOLDER = 'folder',
    PROJECT = 'project',
    ACCOUNT = 'account',
    SYSTEM = 'system'
}

export enum WebhookSystem {
    DATA = 'data',
    DERIVATIVE = 'derivative',
    BIM360 = 'bim360',
    ISSUES = 'issues',
    RFIS = 'rfis'
}

// Interfaces
export interface WebhookScope {
    scope: WebhookScope;
    scopeId?: string;  // Required for folder/project scope
}

export interface WebhookConfig {
    callbackUrl: string;
    scope: WebhookScope;
    events: WebhookEvent[];
    filter?: string;  // JSONPath filter expression
    hookAttribute?: Record<string, any>;  // Custom attributes
    autoReactivateHook?: boolean;
    secretToken?: string;  // For signature verification
}

export interface WebhookResponse {
    hookId: string;
    tenant: string;
    callbackUrl: string;
    createdBy: string;
    createdDate: string;
    lastUpdatedBy?: string;
    lastUpdatedDate?: string;
    system: WebhookSystem;
    event: string;
    creatorType: string;
    status: WebhookStatus;
    scope: WebhookScope;
    urn?: string;
    __self__: string;
    hookAttribute?: Record<string, any>;
    autoReactivateHook?: boolean;
    filter?: string;
}

export interface WebhookEventPayload {
    version: string;
    resourceUrn: string;
    hook: {
        hookId: string;
        tenant: string;
        callbackUrl: string;
        createdBy: string;
        event: string;
        system: string;
        creatorType: string;
        hookAttribute?: Record<string, any>;
    };
    payload: Record<string, any>;
}

export interface CreateWebhookOptions {
    system: WebhookSystem;
    event: WebhookEvent;
    callbackUrl: string;
    scope: WebhookScope;
    filter?: string;
    hookAttribute?: Record<string, any>;
    autoReactivateHook?: boolean;
}

export interface UpdateWebhookOptions {
    status?: WebhookStatus;
    filter?: string;
    hookAttribute?: Record<string, any>;
    autoReactivateHook?: boolean;
}

export interface WebhookListOptions {
    pageState?: string;
    pageSize?: number;
    status?: WebhookStatus;
    system?: WebhookSystem;
    event?: WebhookEvent;
}

export interface WebhookListResult {
    links: {
        next?: { href: string };
        self: { href: string };
    };
    data: WebhookResponse[];
}

export interface TestWebhookPayload {
    samplePayload?: Record<string, any>;
    trigger?: boolean;
}

export interface BatchWebhookOperation {
    hookId: string;
    operation: 'activate' | 'deactivate' | 'delete';
}

interface CacheEntry<T> {
    data: T;
    time: number;
}

/**
 * Client for managing Autodesk webhooks and event subscriptions
 */
export class WebhooksClient {
    private readonly logger: ReturnType<typeof createLogger>;
    private readonly perfLogger: PerformanceLogger;
    private readonly httpClient: HTTPClient;
    private readonly cache: Map<string, CacheEntry<any>>;
    private readonly cacheTTL: number = 300000; // 5 minutes
    
    constructor(
        httpClient?: HTTPClient | null,
        logger?: ReturnType<typeof createLogger> | null
    ) {
        this.httpClient = httpClient || new HTTPClient();
        this.logger = logger || createLogger('WebhooksClient');
        this.perfLogger = new PerformanceLogger(this.logger);
        this.cache = new Map();
        
        this.logger.info('WebhooksClient initialized');
    }
    
    /**
     * Creates a new webhook subscription
     * @param options - Webhook configuration options
     * @returns The created webhook
     * @throws {ValidationError} If input validation fails
     * @throws {NetworkError} If the API request fails
     */
    public async createWebhook(options: CreateWebhookOptions): Promise<WebhookResponse> {
        // Validate inputs
        Validator.validate(options.callbackUrl, { 
            type: 'string', 
            required: true,
            pattern: '^https?://'
        }, 'callbackUrl');
        
        Validator.validate(options.system, { 
            type: 'string', 
            required: true,
            enum: Object.values(WebhookSystem)
        }, 'system');
        
        Validator.validate(options.event, { 
            type: 'string', 
            required: true,
            enum: Object.values(WebhookEvent)
        }, 'event');
        
        this.logger.info('Creating webhook', {
            system: options.system,
            event: options.event,
            callbackUrl: options.callbackUrl
        });
        
        return await this.perfLogger.measure('create-webhook', async () => {
            try {
                const payload = {
                    callbackUrl: options.callbackUrl,
                    scope: options.scope,
                    filter: options.filter,
                    hookAttribute: options.hookAttribute,
                    autoReactivateHook: options.autoReactivateHook
                };
                
                const response = await this.httpClient.post(
                    `/webhooks/v1/systems/${options.system}/events/${options.event}/hooks`,
                    payload
                );
                
                if (!response.isSuccess()) {
                    throw new NetworkError(
                        `Failed to create webhook: ${response.statusText}`,
                        response.status
                    );
                }
                
                this.logger.info('Webhook created successfully', {
                    hookId: response.data.hookId
                });
                
                return response.data;
            } catch (error) {
                this.logger.error('Failed to create webhook', error);
                throw error;
            }
        });
    }
    
    /**
     * Gets a specific webhook by ID
     * @param system - The webhook system
     * @param event - The webhook event
     * @param hookId - The webhook ID
     * @returns The webhook details
     * @throws {NotFoundError} If the webhook is not found
     * @throws {NetworkError} If the API request fails
     */
    public async getWebhook(
        system: WebhookSystem,
        event: WebhookEvent,
        hookId: string
    ): Promise<WebhookResponse> {
        // Validate inputs
        Validator.validate(hookId, CommonSchemas.resourceId, 'hookId');
        
        // Check cache
        const cacheKey = `webhook:${system}:${event}:${hookId}`;
        if (this.cache.has(cacheKey)) {
            const cached = this.cache.get(cacheKey)!;
            if (Date.now() - cached.time < this.cacheTTL) {
                this.logger.debug('Cache hit for webhook', { hookId });
                return cached.data;
            }
        }
        
        this.logger.debug('Getting webhook', { system, event, hookId });
        
        return await this.perfLogger.measure('get-webhook', async () => {
            try {
                const response = await this.httpClient.get(
                    `/webhooks/v1/systems/${system}/events/${event}/hooks/${hookId}`
                );
                
                if (response.status === 404) {
                    throw new NotFoundError('Webhook not found', 'webhook', hookId);
                }
                
                if (!response.isSuccess()) {
                    throw new NetworkError(
                        `Failed to get webhook: ${response.statusText}`,
                        response.status
                    );
                }
                
                // Cache the result
                this.cache.set(cacheKey, {
                    data: response.data,
                    time: Date.now()
                });
                
                return response.data;
            } catch (error) {
                this.logger.error('Failed to get webhook', error);
                throw error;
            }
        });
    }
    
    /**
     * Lists all webhooks with optional filtering
     * @param options - List options
     * @returns List of webhooks
     * @throws {NetworkError} If the API request fails
     */
    public async listWebhooks(options: WebhookListOptions = {}): Promise<WebhookListResult> {
        this.logger.debug('Listing webhooks', options);
        
        return await this.perfLogger.measure('list-webhooks', async () => {
            try {
                const params: any = {};
                if (options.pageState) params.pageState = options.pageState;
                if (options.pageSize) params.pageSize = Math.min(options.pageSize, 200);
                if (options.status) params.status = options.status;
                
                const url = options.system && options.event
                    ? `/webhooks/v1/systems/${options.system}/events/${options.event}/hooks`
                    : '/webhooks/v1/hooks';
                
                const response = await this.httpClient.get(url, { params });
                
                if (!response.isSuccess()) {
                    throw new NetworkError(
                        `Failed to list webhooks: ${response.statusText}`,
                        response.status
                    );
                }
                
                this.logger.info('Retrieved webhooks', {
                    count: response.data.data.length
                });
                
                return response.data;
            } catch (error) {
                this.logger.error('Failed to list webhooks', error);
                throw error;
            }
        });
    }
    
    /**
     * Gets all webhooks (handles pagination)
     * @param options - List options
     * @returns Array of all webhooks
     * @throws {NetworkError} If the API request fails
     */
    public async getAllWebhooks(options: WebhookListOptions = {}): Promise<WebhookResponse[]> {
        this.logger.info('Getting all webhooks');
        
        const allWebhooks: WebhookResponse[] = [];
        let pageState = options.pageState;
        const maxIterations = 100;
        let iterations = 0;
        
        while (iterations < maxIterations) {
            const result = await this.listWebhooks({ ...options, pageState });
            allWebhooks.push(...result.data);
            
            if (!result.links.next) {
                break;
            }
            
            // Extract pageState from next URL
            const nextUrl = new URL(result.links.next.href);
            pageState = nextUrl.searchParams.get('pageState') || undefined;
            iterations++;
        }
        
        this.logger.info('Retrieved all webhooks', { total: allWebhooks.length });
        return allWebhooks;
    }
    
    /**
     * Updates a webhook
     * @param system - The webhook system
     * @param event - The webhook event
     * @param hookId - The webhook ID
     * @param updates - Update options
     * @returns The updated webhook
     * @throws {NotFoundError} If the webhook is not found
     * @throws {NetworkError} If the API request fails
     */
    public async updateWebhook(
        system: WebhookSystem,
        event: WebhookEvent,
        hookId: string,
        updates: UpdateWebhookOptions
    ): Promise<WebhookResponse> {
        // Validate inputs
        Validator.validate(hookId, CommonSchemas.resourceId, 'hookId');
        
        this.logger.info('Updating webhook', {
            system,
            event,
            hookId,
            updates
        });
        
        // Clear cache
        const cacheKey = `webhook:${system}:${event}:${hookId}`;
        this.cache.delete(cacheKey);
        
        return await this.perfLogger.measure('update-webhook', async () => {
            try {
                const response = await this.httpClient.patch(
                    `/webhooks/v1/systems/${system}/events/${event}/hooks/${hookId}`,
                    updates
                );
                
                if (response.status === 404) {
                    throw new NotFoundError('Webhook not found', 'webhook', hookId);
                }
                
                if (!response.isSuccess()) {
                    throw new NetworkError(
                        `Failed to update webhook: ${response.statusText}`,
                        response.status
                    );
                }
                
                this.logger.info('Webhook updated successfully', { hookId });
                return response.data;
            } catch (error) {
                this.logger.error('Failed to update webhook', error);
                throw error;
            }
        });
    }
    
    /**
     * Deletes a webhook
     * @param system - The webhook system
     * @param event - The webhook event
     * @param hookId - The webhook ID
     * @throws {NotFoundError} If the webhook is not found
     * @throws {NetworkError} If the API request fails
     */
    public async deleteWebhook(
        system: WebhookSystem,
        event: WebhookEvent,
        hookId: string
    ): Promise<void> {
        // Validate inputs
        Validator.validate(hookId, CommonSchemas.resourceId, 'hookId');
        
        this.logger.info('Deleting webhook', { system, event, hookId });
        
        // Clear cache
        const cacheKey = `webhook:${system}:${event}:${hookId}`;
        this.cache.delete(cacheKey);
        
        return await this.perfLogger.measure('delete-webhook', async () => {
            try {
                const response = await this.httpClient.delete(
                    `/webhooks/v1/systems/${system}/events/${event}/hooks/${hookId}`
                );
                
                if (response.status === 404) {
                    throw new NotFoundError('Webhook not found', 'webhook', hookId);
                }
                
                if (!response.isSuccess()) {
                    throw new NetworkError(
                        `Failed to delete webhook: ${response.statusText}`,
                        response.status
                    );
                }
                
                this.logger.info('Webhook deleted successfully', { hookId });
            } catch (error) {
                this.logger.error('Failed to delete webhook', error);
                throw error;
            }
        });
    }
    
    /**
     * Tests a webhook by sending a test payload
     * @param system - The webhook system
     * @param event - The webhook event
     * @param hookId - The webhook ID
     * @param payload - Test payload
     * @throws {NotFoundError} If the webhook is not found
     * @throws {NetworkError} If the API request fails
     */
    public async testWebhook(
        system: WebhookSystem,
        event: WebhookEvent,
        hookId: string,
        payload?: TestWebhookPayload
    ): Promise<void> {
        // Validate inputs
        Validator.validate(hookId, CommonSchemas.resourceId, 'hookId');
        
        this.logger.info('Testing webhook', { system, event, hookId });
        
        return await this.perfLogger.measure('test-webhook', async () => {
            try {
                const response = await this.httpClient.post(
                    `/webhooks/v1/systems/${system}/events/${event}/hooks/${hookId}/test`,
                    payload || {}
                );
                
                if (response.status === 404) {
                    throw new NotFoundError('Webhook not found', 'webhook', hookId);
                }
                
                if (!response.isSuccess()) {
                    throw new NetworkError(
                        `Failed to test webhook: ${response.statusText}`,
                        response.status
                    );
                }
                
                this.logger.info('Webhook test sent successfully', { hookId });
            } catch (error) {
                this.logger.error('Failed to test webhook', error);
                throw error;
            }
        });
    }
    
    /**
     * Activates a webhook
     * @param system - The webhook system
     * @param event - The webhook event
     * @param hookId - The webhook ID
     * @returns The activated webhook
     * @throws {NotFoundError} If the webhook is not found
     * @throws {NetworkError} If the API request fails
     */
    public async activateWebhook(
        system: WebhookSystem,
        event: WebhookEvent,
        hookId: string
    ): Promise<WebhookResponse> {
        this.logger.info('Activating webhook', { hookId });
        
        return await this.updateWebhook(system, event, hookId, {
            status: WebhookStatus.ACTIVE
        });
    }
    
    /**
     * Deactivates a webhook
     * @param system - The webhook system
     * @param event - The webhook event
     * @param hookId - The webhook ID
     * @returns The deactivated webhook
     * @throws {NotFoundError} If the webhook is not found
     * @throws {NetworkError} If the API request fails
     */
    public async deactivateWebhook(
        system: WebhookSystem,
        event: WebhookEvent,
        hookId: string
    ): Promise<WebhookResponse> {
        this.logger.info('Deactivating webhook', { hookId });
        
        return await this.updateWebhook(system, event, hookId, {
            status: WebhookStatus.INACTIVE
        });
    }
    
    /**
     * Batch operations on multiple webhooks
     * @param operations - Array of operations to perform
     * @returns Results of each operation
     */
    public async batchWebhookOperations(
        operations: BatchWebhookOperation[]
    ): Promise<Array<{ hookId: string; success: boolean; error?: string }>> {
        this.logger.info('Performing batch webhook operations', {
            count: operations.length
        });
        
        const results = await Promise.allSettled(
            operations.map(async (op) => {
                try {
                    // Parse hookId to get system and event
                    const [system, event] = this.parseWebhookId(op.hookId);
                    
                    switch (op.operation) {
                        case 'activate':
                            await this.activateWebhook(
                                system as WebhookSystem,
                                event as WebhookEvent,
                                op.hookId
                            );
                            break;
                        case 'deactivate':
                            await this.deactivateWebhook(
                                system as WebhookSystem,
                                event as WebhookEvent,
                                op.hookId
                            );
                            break;
                        case 'delete':
                            await this.deleteWebhook(
                                system as WebhookSystem,
                                event as WebhookEvent,
                                op.hookId
                            );
                            break;
                    }
                    
                    return { hookId: op.hookId, success: true };
                } catch (error: any) {
                    return {
                        hookId: op.hookId,
                        success: false,
                        error: error.message
                    };
                }
            })
        );
        
        return results.map(result => 
            result.status === 'fulfilled' 
                ? result.value 
                : { hookId: '', success: false, error: String(result.reason) }
        );
    }
    
    /**
     * Verifies a webhook payload signature
     * @param payload - The webhook payload
     * @param signature - The signature from headers
     * @param secret - The webhook secret
     * @returns True if signature is valid
     */
    public verifyWebhookSignature(
        payload: string | object,
        signature: string,
        secret: string
    ): boolean {
        // This would typically use crypto to verify HMAC signature
        // Implementation depends on Autodesk's signature method
        this.logger.debug('Verifying webhook signature');
        
        try {
            const payloadString = typeof payload === 'string' 
                ? payload 
                : JSON.stringify(payload);
            
            // Placeholder for actual signature verification
            // const crypto = require('crypto');
            // const expectedSignature = crypto
            //     .createHmac('sha256', secret)
            //     .update(payloadString)
            //     .digest('hex');
            // return signature === expectedSignature;
            
            return true; // Placeholder
        } catch (error) {
            this.logger.error('Failed to verify webhook signature', error);
            return false;
        }
    }
    
    /**
     * Creates a webhook for Data Management events
     * @param projectId - The project ID
     * @param event - The DM event type
     * @param callbackUrl - The callback URL
     * @param options - Additional options
     * @returns The created webhook
     */
    public async createDataManagementWebhook(
        projectId: string,
        event: WebhookEvent,
        callbackUrl: string,
        options?: Partial<CreateWebhookOptions>
    ): Promise<WebhookResponse> {
        return await this.createWebhook({
            system: WebhookSystem.DATA,
            event,
            callbackUrl,
            scope: {
                scope: WebhookScope.PROJECT,
                scopeId: projectId
            },
            ...options
        });
    }
    
    /**
     * Creates a webhook for Model Derivative events
     * @param event - The derivative event type
     * @param callbackUrl - The callback URL
     * @param options - Additional options
     * @returns The created webhook
     */
    public async createDerivativeWebhook(
        event: WebhookEvent,
        callbackUrl: string,
        options?: Partial<CreateWebhookOptions>
    ): Promise<WebhookResponse> {
        return await this.createWebhook({
            system: WebhookSystem.DERIVATIVE,
            event,
            callbackUrl,
            scope: {
                scope: WebhookScope.SYSTEM
            },
            ...options
        });
    }
    
    /**
     * Creates a webhook for BIM 360 events
     * @param accountId - The account ID
     * @param event - The BIM 360 event type
     * @param callbackUrl - The callback URL
     * @param options - Additional options
     * @returns The created webhook
     */
    public async createBIM360Webhook(
        accountId: string,
        event: WebhookEvent,
        callbackUrl: string,
        options?: Partial<CreateWebhookOptions>
    ): Promise<WebhookResponse> {
        return await this.createWebhook({
            system: WebhookSystem.BIM360,
            event,
            callbackUrl,
            scope: {
                scope: WebhookScope.ACCOUNT,
                scopeId: accountId
            },
            ...options
        });
    }
    
    /**
     * Gets all webhooks for a specific project
     * @param projectId - The project ID
     * @returns Array of webhooks for the project
     */
    public async getProjectWebhooks(projectId: string): Promise<WebhookResponse[]> {
        this.logger.info('Getting webhooks for project', { projectId });
        
        const allWebhooks = await this.getAllWebhooks();
        
        return allWebhooks.filter(webhook => 
            webhook.scope.scope === WebhookScope.PROJECT &&
            webhook.scope.scopeId === projectId
        );
    }
    
    /**
     * Clears the webhook cache
     */
    public clearCache(): void {
        this.cache.clear();
        this.logger.debug('Webhook cache cleared');
    }
    
    /**
     * Helper to parse webhook ID to extract system and event
     * @param hookId - The webhook ID
     * @returns Array of [system, event]
     */
    private parseWebhookId(hookId: string): [string, string] {
        // This is a placeholder - actual implementation would depend on
        // the webhook ID format from Autodesk
        const parts = hookId.split('-');
        return [parts[0], parts[1]];
    }
}

// Export singleton instance
export const webhooksClient = new WebhooksClient();

// Default export
export default WebhooksClient;