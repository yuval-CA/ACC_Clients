/**
 * ACC Issues Client for Autodesk Construction Cloud
 * Enhanced with validation, caching, batch operations, and comprehensive issue management
 * @module clients/issues-client
 */

import { HTTPClient } from '../core/http-client.js';
import { ValidationError, NotFoundError, NetworkError } from '../core/errors.js';
import { createLogger, PerformanceLogger } from '../core/logger.js';
import { config } from '../core/config.js';
import { Validator, CommonSchemas } from '../core/validators.js';
import { chunkArray, processInParallel, formatDate } from '../utils/index.js';

/**
 * Issue status enumeration
 */
export enum IssueStatus {
    DRAFT = 'draft',
    OPEN = 'open',
    ANSWERED = 'answered',
    WORK_COMPLETED = 'work_completed',
    READY_TO_INSPECT = 'ready_to_inspect',
    NOT_APPROVED = 'not_approved',
    IN_DISPUTE = 'in_dispute',
    CLOSED = 'closed',
    VOID = 'void'
}

/**
 * Issue priority enumeration
 */
export enum IssuePriority {
    P0 = 'p0',
    P1 = 'p1',
    P2 = 'p2',
    P3 = 'p3',
    P4 = 'p4'
}

/**
 * Issue type enumeration
 */
export enum IssueType {
    DESIGN = 'design',
    SAFETY = 'safety',
    QUALITY = 'quality',
    COMMISSIONING = 'commissioning',
    PROJECT_MANAGEMENT = 'project_management'
}

/**
 * Root cause category enumeration
 */
export enum RootCauseCategory {
    COMMUNICATION = 'communication',
    DESIGN = 'design',
    MATERIAL = 'material',
    EQUIPMENT = 'equipment',
    HUMAN_ERROR = 'human_error',
    EXTERNAL = 'external',
    OTHER = 'other'
}

/**
 * Issue query options interface
 */
export interface IssueQueryOptions {
    limit?: number;
    offset?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    status?: string;
    assignedTo?: string;
    createdBy?: string;
    issueType?: string;
    priority?: string;
    createdAfter?: Date;
    createdBefore?: Date;
    updatedAfter?: Date;
    updatedBefore?: Date;
    includeComments?: boolean;
    includeAttachments?: boolean;
}

/**
 * Issue creation data interface
 */
export interface IssueData {
    title: string;
    description?: string;
    status?: IssueStatus;
    priority?: IssuePriority;
    issueType?: string;
    assignedTo?: string;
    assignedToType?: 'user' | 'role' | 'company';
    dueDate?: Date;
    location?: any;
    rootCause?: string;
    tags?: string[];
    customAttributes?: Record<string, any>;
}

/**
 * Comment data interface
 */
export interface CommentData {
    body: string;
    status?: string;
    isPinned?: boolean;
    mentionedUsers?: string[];
}

/**
 * Attachment data interface
 */
export interface AttachmentData {
    urn: string;
    name?: string;
    description?: string;
    metadata?: Record<string, any>;
}

/**
 * Issue result interface
 */
export interface IssueResult {
    id: string;
    type: string;
    attributes: {
        title: string;
        description?: string;
        status: string;
        priority: string;
        issueType?: string;
        createdAt: string;
        updatedAt: string;
        dueDate?: string;
        location?: any;
        rootCause?: string;
        tags?: string[];
        customAttributes?: Record<string, any>;
    };
    relationships?: any;
}

/**
 * Comment result interface
 */
export interface CommentResult {
    id: string;
    type: string;
    attributes: {
        body: string;
        createdAt: string;
        updatedAt?: string;
        isPinned: boolean;
        statusTransition?: {
            status: string;
        };
    };
}

/**
 * Attachment result interface
 */
export interface AttachmentResult {
    id: string;
    type: string;
    attributes: {
        urn: string;
        name?: string;
        description?: string;
        metadata?: Record<string, any>;
    };
}

/**
 * Issue type definition interface
 */
export interface IssueTypeDefinition {
    id: string;
    name: string;
    isActive: boolean;
    subtypes?: IssueTypeDefinition[];
}

/**
 * Root cause definition interface
 */
export interface RootCauseDefinition {
    id: string;
    name: string;
    category: string;
}

/**
 * Custom attribute definition interface
 */
export interface CustomAttributeDefinition {
    id: string;
    name: string;
    type: string;
    required: boolean;
    options?: any[];
}

/**
 * Paginated response interface
 */
export interface PaginatedResponse<T> {
    data: T[];
    meta?: {
        total?: number;
        limit?: number;
        offset?: number;
    };
}

/**
 * Batch update result interface
 */
export interface BatchUpdateResult {
    success: boolean;
    issueId: string;
    result?: IssueResult;
    error?: any;
}

/**
 * Cache entry interface
 */
interface CacheEntry<T> {
    data: T;
    time: number;
}

/**
 * Enhanced ACC Issues Client
 */
export class IssuesClient {
    private readonly logger: ReturnType<typeof createLogger>;
    private readonly perfLogger: PerformanceLogger;
    private readonly httpClient: HTTPClient;
    private readonly cache: {
        issueTypes: Map<string, CacheEntry<IssueTypeDefinition[]>>;
        rootCauses: Map<string, CacheEntry<RootCauseDefinition[]>>;
        customAttributeDefinitions: Map<string, CacheEntry<CustomAttributeDefinition[]>>;
        users: Map<string, CacheEntry<any[]>>;
    };
    private readonly cacheTTL: number;
    private readonly activeOperations: Map<string, any>;

    /**
     * Creates an IssuesClient instance
     */
    constructor(httpClient?: HTTPClient | null, logger?: ReturnType<typeof createLogger> | null) {
        this.logger = logger || createLogger('IssuesClient');
        this.perfLogger = new PerformanceLogger(this.logger);
        
        this.httpClient = httpClient || new HTTPClient({
            baseURL: config.get('endpoints.accIssues', 'https://developer.api.autodesk.com'),
            authProvider: null // Will be set by main client
        });
        
        // Cache for frequently accessed data
        this.cache = {
            issueTypes: new Map(),
            rootCauses: new Map(),
            customAttributeDefinitions: new Map(),
            users: new Map()
        };
        
        this.cacheTTL = config.get('issues.cacheTTL', 300000); // 5 minutes
        
        // Active operations tracking
        this.activeOperations = new Map();
    }
    
    // ===========================
    // ISSUE MANAGEMENT
    // ===========================
    
    /**
     * Creates a new issue
     * @throws {ValidationError} If validation fails
     * @throws {NetworkError} If request fails
     */
    public async createIssue(projectId: string, issueData: IssueData): Promise<IssueResult> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        
        // Validate required fields
        const validatedData = Validator.validateObject(issueData, {
            title: { type: 'string', required: true, min: 1, max: 255 },
            description: { type: 'string', required: false, max: 5000 },
            status: { type: 'string', enum: Object.values(IssueStatus), required: false },
            priority: { type: 'string', enum: Object.values(IssuePriority), required: false },
            issueType: { type: 'string', required: false },
            assignedTo: { type: 'string', required: false },
            assignedToType: { type: 'string', enum: ['user', 'role', 'company'], required: false },
            dueDate: { type: 'date', required: false }
        });
        
        this.logger.info('Creating issue', {
            projectId,
            title: validatedData.title,
            type: validatedData.issueType
        });
        
        const payload: any = {
            data: {
                type: 'issues',
                attributes: {
                    title: validatedData.title,
                    description: validatedData.description,
                    status: validatedData.status || IssueStatus.OPEN,
                    priority: validatedData.priority || IssuePriority.P2,
                    issueType: validatedData.issueType,
                    dueDate: validatedData.dueDate?.toISOString(),
                    location: issueData.location,
                    rootCause: issueData.rootCause,
                    tags: issueData.tags,
                    customAttributes: issueData.customAttributes
                }
            }
        };
        
        // Add assignment if provided
        if (validatedData.assignedTo) {
            payload.data.relationships = {
                assignedTo: {
                    data: {
                        type: validatedData.assignedToType || 'user',
                        id: validatedData.assignedTo
                    }
                }
            };
        }
        
        try {
            const response = await this.perfLogger.measure('create-issue', () =>
                this.httpClient.post(
                    `/construction/issues/v1/projects/${projectId}/issues`,
                    payload,
                    {
                        headers: {
                            'Content-Type': 'application/vnd.api+json'
                        }
                    }
                )
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to create issue: ${response.statusText}`,
                    response.status
                );
            }
            
            const createdIssue = response.data.data as IssueResult;
            
            this.logger.info('Issue created successfully', {
                projectId,
                issueId: createdIssue.id,
                title: createdIssue.attributes.title
            });
            
            return createdIssue;
            
        } catch (error) {
            this.logger.error('Failed to create issue', {
                projectId,
                title: validatedData.title,
                error
            });
            throw error;
        }
    }
    
    /**
     * Retrieves details of a single issue
     * @throws {NotFoundError} If issue not found
     * @throws {NetworkError} If request fails
     */
    public async getIssue(projectId: string, issueId: string): Promise<IssueResult> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        Validator.validate(issueId, { type: 'string', required: true }, 'issueId');
        
        this.logger.debug('Getting issue details', { projectId, issueId });
        
        try {
            const response = await this.httpClient.get(
                `/construction/issues/v1/projects/${projectId}/issues/${issueId}`
            );
            
            if (response.status === 404) {
                throw new NotFoundError(
                    'Issue not found',
                    'issue',
                    issueId
                );
            }
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get issue: ${response.statusText}`,
                    response.status
                );
            }
            
            return response.data.data as IssueResult;
            
        } catch (error) {
            this.logger.error('Failed to get issue', { projectId, issueId, error });
            throw error;
        }
    }
    
    /**
     * Retrieves a list of issues for a project
     * @throws {NetworkError} If request fails
     */
    public async getIssues(projectId: string, options: IssueQueryOptions = {}): Promise<PaginatedResponse<IssueResult>> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        
        const {
            limit = config.get('issues.pageSize', 100),
            offset = 0,
            sortBy,
            sortOrder = 'asc',
            status,
            assignedTo,
            createdBy,
            issueType,
            priority,
            createdAfter,
            createdBefore,
            updatedAfter,
            updatedBefore,
            includeComments = false,
            includeAttachments = false
        } = options;
        
        this.logger.info('Getting issues', {
            projectId,
            limit,
            offset,
            filters: { status, assignedTo, issueType, priority }
        });
        
        try {
            const params: Record<string, any> = {
                'page[limit]': limit,
                'page[offset]': offset
            };
            
            // Sorting
            if (sortBy) {
                params.sort = `${sortOrder === 'desc' ? '-' : ''}${sortBy}`;
            }
            
            // Filters
            if (status) params['filter[status]'] = status;
            if (assignedTo) params['filter[assignedTo]'] = assignedTo;
            if (createdBy) params['filter[createdBy]'] = createdBy;
            if (issueType) params['filter[issueType]'] = issueType;
            if (priority) params['filter[priority]'] = priority;
            
            // Date filters
            if (createdAfter) params['filter[createdAt][gte]'] = createdAfter.toISOString();
            if (createdBefore) params['filter[createdAt][lte]'] = createdBefore.toISOString();
            if (updatedAfter) params['filter[updatedAt][gte]'] = updatedAfter.toISOString();
            if (updatedBefore) params['filter[updatedAt][lte]'] = updatedBefore.toISOString();
            
            // Includes
            const includes: string[] = [];
            if (includeComments) includes.push('comments');
            if (includeAttachments) includes.push('attachments');
            if (includes.length > 0) {
                params.include = includes.join(',');
            }
            
            const response = await this.perfLogger.measure('get-issues', () =>
                this.httpClient.get(
                    `/construction/issues/v1/projects/${projectId}/issues`,
                    { params }
                )
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get issues: ${response.statusText}`,
                    response.status
                );
            }
            
            const data = response.data as PaginatedResponse<IssueResult>;
            
            this.logger.info(`Found ${data.data?.length || 0} issues`, {
                projectId,
                total: data.meta?.total
            });
            
            return data;
            
        } catch (error) {
            this.logger.error('Failed to get issues', { projectId, error });
            throw error;
        }
    }
    
    /**
     * Updates an existing issue
     * @throws {ValidationError} If validation fails
     * @throws {NetworkError} If request fails
     */
    public async updateIssue(projectId: string, issueId: string, updateData: Partial<IssueData>): Promise<IssueResult> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        Validator.validate(issueId, { type: 'string', required: true }, 'issueId');
        
        this.logger.info('Updating issue', {
            projectId,
            issueId,
            updates: Object.keys(updateData)
        });
        
        // Validate update fields if provided
        const validatedData: any = {};
        
        if (updateData.title !== undefined) {
            validatedData.title = Validator.validate(updateData.title, {
                type: 'string',
                min: 1,
                max: 255
            }, 'title');
        }
        
        if (updateData.description !== undefined) {
            validatedData.description = Validator.validate(updateData.description, {
                type: 'string',
                max: 5000
            }, 'description');
        }
        
        if (updateData.status !== undefined) {
            validatedData.status = Validator.validate(updateData.status, {
                type: 'string',
                enum: Object.values(IssueStatus)
            }, 'status');
        }
        
        if (updateData.priority !== undefined) {
            validatedData.priority = Validator.validate(updateData.priority, {
                type: 'string',
                enum: Object.values(IssuePriority)
            }, 'priority');
        }
        
        if (updateData.dueDate !== undefined) {
            validatedData.dueDate = updateData.dueDate?.toISOString();
        }
        
        const payload: any = {
            data: {
                type: 'issues',
                id: issueId,
                attributes: {
                    ...validatedData,
                    location: updateData.location,
                    rootCause: updateData.rootCause,
                    tags: updateData.tags,
                    customAttributes: updateData.customAttributes
                }
            }
        };
        
        // Update assignment if provided
        if (updateData.assignedTo !== undefined) {
            payload.data.relationships = {
                assignedTo: updateData.assignedTo ? {
                    data: {
                        type: updateData.assignedToType || 'user',
                        id: updateData.assignedTo
                    }
                } : null
            };
        }
        
        try {
            const response = await this.httpClient.patch(
                `/construction/issues/v1/projects/${projectId}/issues/${issueId}`,
                payload,
                {
                    headers: {
                        'Content-Type': 'application/vnd.api+json'
                    }
                }
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to update issue: ${response.statusText}`,
                    response.status
                );
            }
            
            this.logger.info('Issue updated successfully', { projectId, issueId });
            
            return response.data.data as IssueResult;
            
        } catch (error) {
            this.logger.error('Failed to update issue', {
                projectId,
                issueId,
                error
            });
            throw error;
        }
    }
    
    /**
     * Gets all issues with automatic pagination
     */
    public async getAllIssues(
        projectId: string, 
        options: IssueQueryOptions & { maxResults?: number } = {}
    ): Promise<IssueResult[]> {
        const { maxResults = 1000, ...queryOptions } = options;
        
        this.logger.info('Getting all issues with pagination', { projectId, maxResults });
        
        const allIssues: IssueResult[] = [];
        let offset = 0;
        const limit = 100;
        let hasMore = true;
        
        while (hasMore && allIssues.length < maxResults) {
            const response = await this.getIssues(projectId, {
                ...queryOptions,
                limit,
                offset
            });
            
            if (!response.data || response.data.length === 0) {
                hasMore = false;
                break;
            }
            
            allIssues.push(...response.data);
            
            // Check if more pages exist
            if (response.meta?.total && allIssues.length >= response.meta.total) {
                hasMore = false;
            } else if (response.data.length < limit) {
                hasMore = false;
            } else {
                offset += limit;
            }
        }
        
        const finalResults = allIssues.slice(0, maxResults);
        
        this.logger.info(`Retrieved ${finalResults.length} total issues`, { projectId });
        
        return finalResults;
    }
    
    /**
     * Batch updates multiple issues
     */
    public async batchUpdateIssues(
        projectId: string, 
        issueUpdates: Array<{ issueId: string; updateData: Partial<IssueData> }>, 
        options: { concurrency?: number } = {}
    ): Promise<BatchUpdateResult[]> {
        const { concurrency = 5 } = options;
        
        this.logger.info('Batch updating issues', {
            projectId,
            count: issueUpdates.length,
            concurrency
        });
        
        const results = await processInParallel(
            issueUpdates,
            async (update) => {
                try {
                    const result = await this.updateIssue(
                        projectId,
                        update.issueId,
                        update.updateData
                    );
                    return { success: true, issueId: update.issueId, result };
                } catch (error) {
                    this.logger.error('Batch update failed for issue', {
                        issueId: update.issueId,
                        error
                    });
                    return { success: false, issueId: update.issueId, error };
                }
            },
            concurrency
        );
        
        const succeeded = results.filter(r => r.success).length;
        const failed = results.filter(r => !r.success).length;
        
        this.logger.info('Batch update completed', {
            projectId,
            succeeded,
            failed
        });
        
        return results;
    }
    
    /**
     * Deletes an issue
     */
    public async deleteIssue(projectId: string, issueId: string): Promise<boolean> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        Validator.validate(issueId, { type: 'string', required: true }, 'issueId');
        
        this.logger.info('Deleting issue', { projectId, issueId });
        
        try {
            const response = await this.httpClient.delete(
                `/construction/issues/v1/projects/${projectId}/issues/${issueId}`
            );
            
            const success = response.isSuccess() || response.status === 204;
            
            if (success) {
                this.logger.info('Issue deleted successfully', { projectId, issueId });
            } else {
                this.logger.warn('Failed to delete issue', {
                    projectId,
                    issueId,
                    status: response.status
                });
            }
            
            return success;
            
        } catch (error) {
            this.logger.error('Error deleting issue', { projectId, issueId, error });
            return false;
        }
    }
    
    // ===========================
    // ATTACHMENT MANAGEMENT
    // ===========================
    
    /**
     * Attaches a file to an existing issue
     * @throws {ValidationError} If validation fails
     * @throws {NetworkError} If request fails
     */
    public async createAttachment(projectId: string, issueId: string, attachmentData: AttachmentData): Promise<AttachmentResult> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        Validator.validate(issueId, { type: 'string', required: true }, 'issueId');
        Validator.validate(attachmentData.urn, CommonSchemas.urn, 'urn');
        
        this.logger.info('Creating attachment', {
            projectId,
            issueId,
            urn: attachmentData.urn
        });
        
        const payload = {
            data: {
                type: 'attachments',
                attributes: {
                    urn: attachmentData.urn,
                    name: attachmentData.name,
                    description: attachmentData.description,
                    metadata: attachmentData.metadata
                }
            }
        };
        
        try {
            const response = await this.perfLogger.measure('create-attachment', () =>
                this.httpClient.post(
                    `/construction/issues/v1/projects/${projectId}/issues/${issueId}/attachments`,
                    payload,
                    {
                        headers: {
                            'Content-Type': 'application/vnd.api+json'
                        }
                    }
                )
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to create attachment: ${response.statusText}`,
                    response.status
                );
            }
            
            this.logger.info('Attachment created successfully', {
                projectId,
                issueId,
                attachmentId: response.data.data?.id
            });
            
            return response.data.data as AttachmentResult;
            
        } catch (error) {
            this.logger.error('Failed to create attachment', {
                projectId,
                issueId,
                error
            });
            throw error;
        }
    }
    
    /**
     * Gets attachments for an issue
     */
    public async getAttachments(
        projectId: string, 
        issueId: string, 
        options: { limit?: number; offset?: number } = {}
    ): Promise<AttachmentResult[]> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        Validator.validate(issueId, { type: 'string', required: true }, 'issueId');
        
        const {
            limit = config.get('issues.attachmentsPageSize', 50),
            offset = 0
        } = options;
        
        this.logger.debug('Getting attachments', { projectId, issueId });
        
        try {
            const params = {
                'page[limit]': limit,
                'page[offset]': offset
            };
            
            const response = await this.httpClient.get(
                `/construction/issues/v1/projects/${projectId}/issues/${issueId}/attachments`,
                { params }
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get attachments: ${response.statusText}`,
                    response.status
                );
            }
            
            const attachments = response.data.data as AttachmentResult[] || [];
            
            this.logger.debug(`Found ${attachments.length} attachments`, {
                projectId,
                issueId
            });
            
            return attachments;
            
        } catch (error) {
            this.logger.error('Failed to get attachments', {
                projectId,
                issueId,
                error
            });
            throw error;
        }
    }
    
    /**
     * Deletes an attachment
     */
    public async deleteAttachment(projectId: string, issueId: string, attachmentId: string): Promise<boolean> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        Validator.validate(issueId, { type: 'string', required: true }, 'issueId');
        Validator.validate(attachmentId, { type: 'string', required: true }, 'attachmentId');
        
        this.logger.info('Deleting attachment', {
            projectId,
            issueId,
            attachmentId
        });
        
        try {
            const response = await this.httpClient.delete(
                `/construction/issues/v1/projects/${projectId}/issues/${issueId}/attachments/${attachmentId}`
            );
            
            const success = response.isSuccess() || response.status === 204;
            
            if (success) {
                this.logger.info('Attachment deleted', { attachmentId });
            } else {
                this.logger.warn('Failed to delete attachment', {
                    attachmentId,
                    status: response.status
                });
            }
            
            return success;
            
        } catch (error) {
            this.logger.error('Error deleting attachment', {
                attachmentId,
                error
            });
            return false;
        }
    }
    
    // ===========================
    // COMMENT MANAGEMENT
    // ===========================
    
    /**
     * Retrieves all comments for an issue
     * @throws {NetworkError} If request fails
     */
    public async getComments(
        projectId: string, 
        issueId: string, 
        options: { limit?: number; offset?: number; sortOrder?: 'asc' | 'desc' } = {}
    ): Promise<CommentResult[]> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        Validator.validate(issueId, { type: 'string', required: true }, 'issueId');
        
        const {
            limit = config.get('issues.commentsPageSize', 100),
            offset = 0,
            sortOrder = 'desc'
        } = options;
        
        this.logger.debug('Getting comments', { projectId, issueId });
        
        try {
            const params = {
                'page[limit]': limit,
                'page[offset]': offset,
                sort: sortOrder === 'desc' ? '-createdAt' : 'createdAt'
            };
            
            const response = await this.httpClient.get(
                `/construction/issues/v1/projects/${projectId}/issues/${issueId}/comments`,
                { params }
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get comments: ${response.statusText}`,
                    response.status
                );
            }
            
            const comments = response.data.data as CommentResult[] || [];
            
            this.logger.debug(`Found ${comments.length} comments`, {
                projectId,
                issueId
            });
            
            return comments;
            
        } catch (error) {
            this.logger.error('Failed to get comments', {
                projectId,
                issueId,
                error
            });
            throw error;
        }
    }
    
    /**
     * Adds a new comment to an issue
     * @throws {ValidationError} If validation fails
     * @throws {NetworkError} If request fails
     */
    public async createComment(projectId: string, issueId: string, commentData: CommentData): Promise<CommentResult> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        Validator.validate(issueId, { type: 'string', required: true }, 'issueId');
        
        // Validate comment body
        const validatedData = Validator.validateObject(commentData, {
            body: { type: 'string', required: true, min: 1, max: 10000 },
            status: { type: 'string', enum: Object.values(IssueStatus), required: false },
            isPinned: { type: 'boolean', required: false }
        });
        
        this.logger.info('Creating comment', {
            projectId,
            issueId,
            bodyLength: validatedData.body.length,
            hasStatusChange: !!validatedData.status
        });
        
        const payload: any = {
            data: {
                type: 'comments',
                attributes: {
                    body: validatedData.body,
                    isPinned: validatedData.isPinned || false,
                    mentionedUsers: commentData.mentionedUsers
                }
            }
        };
        
        // Add status transition if provided
        if (validatedData.status) {
            payload.data.attributes.statusTransition = {
                status: validatedData.status
            };
        }
        
        try {
            const response = await this.perfLogger.measure('create-comment', () =>
                this.httpClient.post(
                    `/construction/issues/v1/projects/${projectId}/issues/${issueId}/comments`,
                    payload,
                    {
                        headers: {
                            'Content-Type': 'application/vnd.api+json'
                        }
                    }
                )
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to create comment: ${response.statusText}`,
                    response.status
                );
            }
            
            this.logger.info('Comment created successfully', {
                projectId,
                issueId,
                commentId: response.data.data?.id
            });
            
            return response.data.data as CommentResult;
            
        } catch (error) {
            this.logger.error('Failed to create comment', {
                projectId,
                issueId,
                error
            });
            throw error;
        }
    }
    
    /**
     * Updates a comment
     */
    public async updateComment(
        projectId: string, 
        issueId: string, 
        commentId: string, 
        updateData: Partial<CommentData>
    ): Promise<CommentResult> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        Validator.validate(issueId, { type: 'string', required: true }, 'issueId');
        Validator.validate(commentId, { type: 'string', required: true }, 'commentId');
        
        this.logger.info('Updating comment', {
            projectId,
            issueId,
            commentId
        });
        
        const payload = {
            data: {
                type: 'comments',
                id: commentId,
                attributes: updateData
            }
        };
        
        try {
            const response = await this.httpClient.patch(
                `/construction/issues/v1/projects/${projectId}/issues/${issueId}/comments/${commentId}`,
                payload,
                {
                    headers: {
                        'Content-Type': 'application/vnd.api+json'
                    }
                }
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to update comment: ${response.statusText}`,
                    response.status
                );
            }
            
            this.logger.info('Comment updated', { commentId });
            
            return response.data.data as CommentResult;
            
        } catch (error) {
            this.logger.error('Failed to update comment', {
                commentId,
                error
            });
            throw error;
        }
    }
    
    /**
     * Deletes a comment
     */
    public async deleteComment(projectId: string, issueId: string, commentId: string): Promise<boolean> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        Validator.validate(issueId, { type: 'string', required: true }, 'issueId');
        Validator.validate(commentId, { type: 'string', required: true }, 'commentId');
        
        this.logger.info('Deleting comment', {
            projectId,
            issueId,
            commentId
        });
        
        try {
            const response = await this.httpClient.delete(
                `/construction/issues/v1/projects/${projectId}/issues/${issueId}/comments/${commentId}`
            );
            
            const success = response.isSuccess() || response.status === 204;
            
            if (success) {
                this.logger.info('Comment deleted', { commentId });
            } else {
                this.logger.warn('Failed to delete comment', {
                    commentId,
                    status: response.status
                });
            }
            
            return success;
            
        } catch (error) {
            this.logger.error('Error deleting comment', {
                commentId,
                error
            });
            return false;
        }
    }
    
    // ===========================
    // METADATA MANAGEMENT
    // ===========================
    
    /**
     * Retrieves the configured issue types for a project
     * @throws {NetworkError} If request fails
     */
    public async getIssueTypes(
        projectId: string, 
        options: { includeSubtypes?: boolean; includeInactive?: boolean; useCache?: boolean } = {}
    ): Promise<IssueTypeDefinition[]> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        
        const {
            includeSubtypes = true,
            includeInactive = false,
            useCache = true
        } = options;
        
        // Check cache
        const cacheKey = `${projectId}_types_${includeSubtypes}_${includeInactive}`;
        if (useCache && this.cache.issueTypes.has(cacheKey)) {
            const cached = this.cache.issueTypes.get(cacheKey)!;
            if (Date.now() - cached.time < this.cacheTTL) {
                this.logger.debug('Returning cached issue types');
                return cached.data;
            }
        }
        
        this.logger.info('Getting issue types', {
            projectId,
            includeSubtypes,
            includeInactive
        });
        
        try {
            const params: Record<string, any> = {};
            if (includeSubtypes) params.include = 'subtypes';
            if (!includeInactive) params['filter[isActive]'] = true;
            
            const response = await this.httpClient.get(
                `/construction/issues/v1/projects/${projectId}/issue-types`,
                { params }
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get issue types: ${response.statusText}`,
                    response.status
                );
            }
            
            const types = response.data.data as IssueTypeDefinition[] || [];
            
            // Cache results
            if (useCache) {
                this.cache.issueTypes.set(cacheKey, {
                    data: types,
                    time: Date.now()
                });
            }
            
            this.logger.info(`Found ${types.length} issue types`, { projectId });
            
            return types;
            
        } catch (error) {
            this.logger.error('Failed to get issue types', { projectId, error });
            throw error;
        }
    }
    
    /**
     * Retrieves the configured root cause categories for a project
     * @throws {NetworkError} If request fails
     */
    public async getRootCauses(
        projectId: string, 
        options: { issueType?: string | null; useCache?: boolean } = {}
    ): Promise<RootCauseDefinition[]> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        
        const {
            issueType = null,
            useCache = true
        } = options;
        
        // Check cache
        const cacheKey = `${projectId}_rootcauses_${issueType || 'all'}`;
        if (useCache && this.cache.rootCauses.has(cacheKey)) {
            const cached = this.cache.rootCauses.get(cacheKey)!;
            if (Date.now() - cached.time < this.cacheTTL) {
                this.logger.debug('Returning cached root causes');
                return cached.data;
            }
        }
        
        this.logger.info('Getting root causes', { projectId, issueType });
        
        try {
            const params: Record<string, any> = {};
            if (issueType) params['filter[issueType]'] = issueType;
            
            const response = await this.httpClient.get(
                `/construction/issues/v1/projects/${projectId}/root-causes`,
                { params }
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get root causes: ${response.statusText}`,
                    response.status
                );
            }
            
            const rootCauses = response.data.data as RootCauseDefinition[] || [];
            
            // Cache results
            if (useCache) {
                this.cache.rootCauses.set(cacheKey, {
                    data: rootCauses,
                    time: Date.now()
                });
            }
            
            this.logger.info(`Found ${rootCauses.length} root causes`, { projectId });
            
            return rootCauses;
            
        } catch (error) {
            this.logger.error('Failed to get root causes', { projectId, error });
            throw error;
        }
    }
    
    /**
     * Gets custom attribute definitions
     */
    public async getCustomAttributeDefinitions(
        projectId: string, 
        options: { useCache?: boolean } = {}
    ): Promise<CustomAttributeDefinition[]> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        
        const { useCache = true } = options;
        
        // Check cache
        if (useCache && this.cache.customAttributeDefinitions.has(projectId)) {
            const cached = this.cache.customAttributeDefinitions.get(projectId)!;
            if (Date.now() - cached.time < this.cacheTTL) {
                this.logger.debug('Returning cached custom attribute definitions');
                return cached.data;
            }
        }
        
        this.logger.info('Getting custom attribute definitions', { projectId });
        
        try {
            const response = await this.httpClient.get(
                `/construction/issues/v1/projects/${projectId}/custom-attribute-definitions`
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get custom attributes: ${response.statusText}`,
                    response.status
                );
            }
            
            const definitions = response.data.data as CustomAttributeDefinition[] || [];
            
            // Cache results
            if (useCache) {
                this.cache.customAttributeDefinitions.set(projectId, {
                    data: definitions,
                    time: Date.now()
                });
            }
            
            this.logger.info(`Found ${definitions.length} custom attribute definitions`, {
                projectId
            });
            
            return definitions;
            
        } catch (error) {
            this.logger.error('Failed to get custom attribute definitions', {
                projectId,
                error
            });
            throw error;
        }
    }
    
    /**
     * Gets issue statistics
     */
    public async getIssueStatistics(
        projectId: string, 
        options: { groupBy?: string; dateFrom?: Date; dateTo?: Date } = {}
    ): Promise<any> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        
        const {
            groupBy = 'status',
            dateFrom,
            dateTo
        } = options;
        
        this.logger.info('Getting issue statistics', {
            projectId,
            groupBy
        });
        
        try {
            const params: Record<string, any> = { groupBy };
            
            if (dateFrom) params.dateFrom = dateFrom.toISOString();
            if (dateTo) params.dateTo = dateTo.toISOString();
            
            const response = await this.perfLogger.measure('get-statistics', () =>
                this.httpClient.get(
                    `/construction/issues/v1/projects/${projectId}/issues/statistics`,
                    { params }
                )
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get statistics: ${response.statusText}`,
                    response.status
                );
            }
            
            return response.data;
            
        } catch (error) {
            this.logger.error('Failed to get issue statistics', {
                projectId,
                error
            });
            throw error;
        }
    }
    
    // ===========================
    // CACHE MANAGEMENT
    // ===========================
    
    /**
     * Clears all caches
     */
    public clearCache(): void {
        this.cache.issueTypes.clear();
        this.cache.rootCauses.clear();
        this.cache.customAttributeDefinitions.clear();
        this.cache.users.clear();
        this.logger.info('Cache cleared');
    }
    
    /**
     * Clears cache for specific project
     */
    public clearProjectCache(projectId: string): void {
        // Clear direct project caches
        this.cache.customAttributeDefinitions.delete(projectId);
        
        // Clear issue types for this project
        for (const key of this.cache.issueTypes.keys()) {
            if (key.startsWith(projectId)) {
                this.cache.issueTypes.delete(key);
            }
        }
        
        // Clear root causes for this project
        for (const key of this.cache.rootCauses.keys()) {
            if (key.startsWith(projectId)) {
                this.cache.rootCauses.delete(key);
            }
        }
        
        this.logger.info('Project cache cleared', { projectId });
    }
    
    /**
     * Gets active operations
     */
    public getActiveOperations(): Map<string, any> {
        return new Map(this.activeOperations);
    }
}

// Create singleton instance
export const issuesClient = new IssuesClient();

// Export default
export default IssuesClient;