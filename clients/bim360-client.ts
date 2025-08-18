/**
 * BIM360/ACC Client for Autodesk Platform Services
 * Enhanced with validation, pagination, and batch operations
 * @module clients/bim360-client
 */

import { HTTPClient } from '../core/http-client.js';
import { ValidationError, NotFoundError, NetworkError } from '../core/errors.js';
import { createLogger, PerformanceLogger } from '../core/logger.js';
import { config } from '../core/config.js';
import { Validator, CommonSchemas } from '../core/validators.js';
import { chunkArray, processInParallel } from '../utils/index.js';

/**
 * Issue status enumeration
 */
export enum IssueStatus {
    OPEN = 'open',
    PENDING = 'pending',
    IN_PROGRESS = 'in_progress',
    IN_REVIEW = 'in_review',
    CLOSED = 'closed',
    VOID = 'void'
}

/**
 * Issue priority enumeration
 */
export enum IssuePriority {
    LOW = 'low',
    NORMAL = 'normal',
    HIGH = 'high',
    CRITICAL = 'critical'
}

/**
 * RFI status enumeration
 */
export enum RFIStatus {
    DRAFT = 'draft',
    SUBMITTED = 'submitted',
    OPEN = 'open',
    ANSWERED = 'answered',
    CLOSED = 'closed',
    VOID = 'void'
}

/**
 * Issue query options interface
 */
export interface IssueQueryOptions {
    limit?: number;
    offset?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    filterStatus?: string;
    filterCreatedBy?: string;
    filterAssignedTo?: string;
    filterCreatedAfter?: Date;
    filterCreatedBefore?: Date;
}

/**
 * Issue data interface
 */
export interface IssueData {
    title: string;
    description?: string;
    status?: IssueStatus;
    priority?: IssuePriority;
    assigned_to?: string;
    due_date?: Date;
    location?: any;
    attachments?: any[];
}

/**
 * Issue update interface
 */
export interface IssueUpdate {
    issueId: string;
    updates: Partial<IssueData>;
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
        created_at: string;
        updated_at: string;
        assigned_to?: string;
        due_date?: string;
    };
    relationships?: any;
}

/**
 * Paginated response interface
 */
export interface PaginatedResponse<T> {
    results: T[];
    pagination?: {
        limit: number;
        offset: number;
        totalResults: number;
    };
}

/**
 * RFI data interface
 */
export interface RFIData {
    title: string;
    description?: string;
    status?: RFIStatus;
    assigned_to?: string;
    due_date?: Date;
    questions?: string[];
}

/**
 * RFI result interface
 */
export interface RFIResult {
    id: string;
    title: string;
    status: string;
    created_at: string;
    updated_at: string;
}

/**
 * User data interface
 */
export interface UserData {
    email: string;
    first_name?: string;
    last_name?: string;
    company?: string;
    role?: string;
}

/**
 * Location data interface
 */
export interface LocationData {
    name: string;
    parentId?: string | null;
    barcode?: string;
}

/**
 * Location node interface
 */
export interface LocationNode {
    id: string;
    name: string;
    parentId?: string;
    barcode?: string;
    children?: LocationNode[];
}

/**
 * Issue type interface
 */
export interface IssueType {
    id: string;
    title: string;
    isActive: boolean;
    subtypes?: IssueType[];
}

/**
 * Cache entry interface
 */
interface CacheEntry<T> {
    data: T;
    time: number;
}

/**
 * Batch update result interface
 */
export interface BatchUpdateResult {
    success: boolean;
    issueId: string;
    result?: any;
    error?: any;
}

/**
 * Enhanced BIM360/ACC Client
 */
export class BIM360Client {
    private readonly logger: ReturnType<typeof createLogger>;
    private readonly perfLogger: PerformanceLogger;
    private readonly httpClient: HTTPClient;
    private readonly cache: {
        issueTypes: Map<string, CacheEntry<IssueType[]>>;
        locations: Map<string, CacheEntry<LocationNode[]>>;
        users: Map<string, CacheEntry<UserData[]>>;
    };
    private readonly cacheTTL: number = 300000; // 5 minutes

    /**
     * Creates a BIM360Client instance
     */
    constructor(httpClient?: HTTPClient | null, logger?: ReturnType<typeof createLogger> | null) {
        this.logger = logger || createLogger('BIM360Client');
        this.perfLogger = new PerformanceLogger(this.logger);
        
        this.httpClient = httpClient || new HTTPClient({
            baseURL: config.get('endpoints.base'),
            authProvider: null // Will be set by main client
        });
        
        // Cache for frequently accessed data
        this.cache = {
            issueTypes: new Map(),
            locations: new Map(),
            users: new Map()
        };
    }
    
    // ===========================
    // ISSUES MANAGEMENT
    // ===========================
    
    /**
     * Gets issues for a project
     */
    public async getIssues(projectId: string, options: IssueQueryOptions = {}): Promise<PaginatedResponse<IssueResult>> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        
        const {
            limit = config.get('bim360.issuesPageSize', 100),
            offset = 0,
            sortBy,
            sortOrder = 'asc',
            filterStatus,
            filterCreatedBy,
            filterAssignedTo,
            filterCreatedAfter,
            filterCreatedBefore
        } = options;
        
        this.logger.info('Getting issues', {
            projectId,
            limit,
            offset,
            filters: { filterStatus, filterCreatedBy, filterAssignedTo }
        });
        
        try {
            const params: Record<string, any> = {
                limit,
                offset
            };
            
            // Sorting
            if (sortBy) {
                params.sort = `${sortOrder === 'desc' ? '-' : ''}${sortBy}`;
            }
            
            // Filters
            if (filterStatus) {
                params['filter[status]'] = filterStatus;
            }
            if (filterCreatedBy) {
                params['filter[created_by]'] = filterCreatedBy;
            }
            if (filterAssignedTo) {
                params['filter[assigned_to]'] = filterAssignedTo;
            }
            if (filterCreatedAfter) {
                params['filter[created_at][gt]'] = filterCreatedAfter.toISOString();
            }
            if (filterCreatedBefore) {
                params['filter[created_at][lt]'] = filterCreatedBefore.toISOString();
            }
            
            const response = await this.perfLogger.measure('get-issues', () =>
                this.httpClient.get(
                    `/issues/v1/containers/${projectId}/quality-issues`,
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
            
            this.logger.info(`Found ${data.results?.length || 0} issues`, {
                projectId,
                pagination: data.pagination
            });
            
            return data;
            
        } catch (error) {
            this.logger.error('Failed to get issues', { projectId, error });
            throw error;
        }
    }
    
    /**
     * Gets all issues with automatic pagination
     */
    public async getAllIssues(projectId: string, options: { maxResults?: number } & IssueQueryOptions = {}): Promise<IssueResult[]> {
        const { maxResults = 1000, ...queryOptions } = options;
        
        this.logger.info('Getting all issues', { projectId, maxResults });
        
        const allIssues: IssueResult[] = [];
        let offset = 0;
        const limit = 100;
        
        while (allIssues.length < maxResults) {
            const response = await this.getIssues(projectId, {
                ...queryOptions,
                limit,
                offset
            });
            
            if (!response.results || response.results.length === 0) {
                break;
            }
            
            allIssues.push(...response.results);
            
            // Check if more pages exist
            if (!response.pagination?.totalResults || 
                allIssues.length >= response.pagination.totalResults) {
                break;
            }
            
            offset += limit;
        }
        
        this.logger.info(`Retrieved ${allIssues.length} total issues`, { projectId });
        
        return allIssues.slice(0, maxResults);
    }
    
    /**
     * Gets single issue details
     */
    public async getIssue(projectId: string, issueId: string): Promise<IssueResult> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        Validator.validate(issueId, { type: 'string', required: true }, 'issueId');
        
        this.logger.debug('Getting issue details', { projectId, issueId });
        
        try {
            const response = await this.httpClient.get(
                `/issues/v1/containers/${projectId}/quality-issues/${issueId}`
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
            
            return response.data as IssueResult;
            
        } catch (error) {
            this.logger.error('Failed to get issue', { projectId, issueId, error });
            throw error;
        }
    }
    
    /**
     * Creates a new issue
     */
    public async createIssue(projectId: string, issueData: IssueData): Promise<IssueResult> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        
        // Validate required fields
        const validatedData = Validator.validateObject(issueData, {
            title: { type: 'string', required: true, min: 1, max: 255 },
            description: { type: 'string', required: false },
            status: { type: 'string', enum: Object.values(IssueStatus), required: false },
            priority: { type: 'string', enum: Object.values(IssuePriority), required: false },
            assigned_to: { type: 'string', required: false },
            due_date: { type: 'date', required: false }
        });
        
        this.logger.info('Creating issue', {
            projectId,
            title: validatedData.title
        });
        
        const payload = {
            data: {
                type: 'quality_issues',
                attributes: {
                    title: validatedData.title,
                    description: validatedData.description,
                    status: validatedData.status || IssueStatus.OPEN,
                    priority: validatedData.priority || IssuePriority.NORMAL,
                    assigned_to: validatedData.assigned_to,
                    due_date: validatedData.due_date?.toISOString(),
                    location: issueData.location,
                    attachments: issueData.attachments
                }
            }
        };
        
        try {
            const response = await this.httpClient.post(
                `/issues/v1/containers/${projectId}/quality-issues`,
                payload,
                {
                    headers: {
                        'Content-Type': 'application/vnd.api+json'
                    }
                }
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to create issue: ${response.statusText}`,
                    response.status
                );
            }
            
            this.logger.info('Issue created', {
                projectId,
                issueId: response.data.data?.id
            });
            
            return response.data as IssueResult;
            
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
     * Updates an issue
     */
    public async updateIssue(projectId: string, issueId: string, updates: Partial<IssueData>): Promise<IssueResult> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        Validator.validate(issueId, { type: 'string', required: true }, 'issueId');
        
        this.logger.info('Updating issue', {
            projectId,
            issueId,
            updates: Object.keys(updates)
        });
        
        const payload = {
            data: {
                type: 'quality_issues',
                id: issueId,
                attributes: updates
            }
        };
        
        try {
            const response = await this.httpClient.patch(
                `/issues/v1/containers/${projectId}/quality-issues/${issueId}`,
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
            
            this.logger.info('Issue updated', { projectId, issueId });
            
            return response.data as IssueResult;
            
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
     * Batch updates multiple issues
     */
    public async batchUpdateIssues(
        projectId: string, 
        issueUpdates: IssueUpdate[], 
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
                        update.updates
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
    
    // ===========================
    // ISSUE TYPES AND METADATA
    // ===========================
    
    /**
     * Gets issue types for a project
     */
    public async getIssueTypes(
        projectId: string, 
        options: { includeSubtypes?: boolean; useCache?: boolean } = {}
    ): Promise<IssueType[]> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        
        const { includeSubtypes = false, useCache = true } = options;
        
        // Check cache
        const cacheKey = `${projectId}_${includeSubtypes}`;
        if (useCache && this.cache.issueTypes.has(cacheKey)) {
            const cached = this.cache.issueTypes.get(cacheKey)!;
            if (Date.now() - cached.time < this.cacheTTL) {
                this.logger.debug('Returning cached issue types');
                return cached.data;
            }
        }
        
        this.logger.info('Getting issue types', { projectId, includeSubtypes });
        
        try {
            const params: Record<string, any> = {};
            if (includeSubtypes) {
                params.include = 'subtypes';
            }
            
            const response = await this.httpClient.get(
                `/issues/v1/containers/${projectId}/ng-issue-types`,
                { params }
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get issue types: ${response.statusText}`,
                    response.status
                );
            }
            
            const types = response.data.results as IssueType[] || [];
            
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
    
    // ===========================
    // RFI MANAGEMENT
    // ===========================
    
    /**
     * Gets RFIs for a project
     */
    public async getRFIs(
        containerId: string, 
        options: { limit?: number; offset?: number; filterStatus?: string } = {}
    ): Promise<PaginatedResponse<RFIResult>> {
        Validator.validate(containerId, { type: 'string', required: true }, 'containerId');
        
        const {
            limit = config.get('bim360.rfisPageSize', 50),
            offset = 0,
            filterStatus
        } = options;
        
        this.logger.info('Getting RFIs', {
            containerId,
            limit,
            offset,
            filterStatus
        });
        
        try {
            const params: Record<string, any> = { limit, offset };
            
            if (filterStatus) {
                params['filter[status]'] = filterStatus;
            }
            
            const response = await this.httpClient.get(
                `/bim360/rfis/v2/containers/${containerId}/rfis`,
                { params }
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get RFIs: ${response.statusText}`,
                    response.status
                );
            }
            
            const data = response.data as PaginatedResponse<RFIResult>;
            
            this.logger.info(`Found ${data.results?.length || 0} RFIs`, {
                containerId
            });
            
            return data;
            
        } catch (error) {
            this.logger.error('Failed to get RFIs', { containerId, error });
            throw error;
        }
    }
    
    /**
     * Creates an RFI
     */
    public async createRFI(containerId: string, rfiData: RFIData): Promise<RFIResult> {
        Validator.validate(containerId, { type: 'string', required: true }, 'containerId');
        
        // Validate required fields
        Validator.validate(rfiData.title, {
            type: 'string',
            required: true,
            min: 1,
            max: 255
        }, 'title');
        
        this.logger.info('Creating RFI', {
            containerId,
            title: rfiData.title
        });
        
        try {
            const response = await this.httpClient.post(
                `/bim360/rfis/v2/containers/${containerId}/rfis`,
                rfiData
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to create RFI: ${response.statusText}`,
                    response.status
                );
            }
            
            this.logger.info('RFI created', {
                containerId,
                rfiId: response.data.id
            });
            
            return response.data as RFIResult;
            
        } catch (error) {
            this.logger.error('Failed to create RFI', {
                containerId,
                title: rfiData.title,
                error
            });
            throw error;
        }
    }
    
    // ===========================
    // USER MANAGEMENT
    // ===========================
    
    /**
     * Gets project users
     */
    public async getProjectUsers(
        projectId: string, 
        options: { limit?: number; offset?: number; sort?: string; field?: string; useCache?: boolean } = {}
    ): Promise<UserData[]> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        
        const {
            limit = config.get('bim360.usersPageSize', 200),
            offset = 0,
            sort,
            field,
            useCache = true
        } = options;
        
        // Check cache
        if (useCache && this.cache.users.has(projectId)) {
            const cached = this.cache.users.get(projectId)!;
            if (Date.now() - cached.time < this.cacheTTL) {
                this.logger.debug('Returning cached users');
                return cached.data;
            }
        }
        
        this.logger.info('Getting project users', { projectId, limit });
        
        try {
            const params: Record<string, any> = { limit, offset };
            
            if (sort) params.sort = sort;
            if (field) params.field = field;
            
            const response = await this.perfLogger.measure('get-users', () =>
                this.httpClient.get(
                    `/bim360/admin/v1/projects/${projectId}/users`,
                    { params }
                )
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get project users: ${response.statusText}`,
                    response.status
                );
            }
            
            const users = response.data as UserData[];
            
            // Cache results
            if (useCache) {
                this.cache.users.set(projectId, {
                    data: users,
                    time: Date.now()
                });
            }
            
            this.logger.info(`Found ${users.length} users`, { projectId });
            
            return users;
            
        } catch (error) {
            this.logger.error('Failed to get project users', { projectId, error });
            throw error;
        }
    }
    
    /**
     * Adds user to project
     */
    public async addProjectUser(projectId: string, userData: UserData): Promise<UserData> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        
        // Validate email
        Validator.validate(userData.email, {
            type: 'email',
            required: true
        }, 'email');
        
        this.logger.info('Adding user to project', {
            projectId,
            email: userData.email
        });
        
        try {
            const response = await this.httpClient.post(
                `/bim360/admin/v1/projects/${projectId}/users`,
                userData
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to add user: ${response.statusText}`,
                    response.status
                );
            }
            
            // Clear cache
            this.cache.users.delete(projectId);
            
            this.logger.info('User added to project', {
                projectId,
                email: userData.email
            });
            
            return response.data as UserData;
            
        } catch (error) {
            this.logger.error('Failed to add user', {
                projectId,
                email: userData.email,
                error
            });
            throw error;
        }
    }
    
    // ===========================
    // LOCATIONS
    // ===========================
    
    /**
     * Gets locations (areas) in a project
     */
    public async getLocations(projectId: string, options: { useCache?: boolean } = {}): Promise<LocationNode[]> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        
        const { useCache = true } = options;
        
        // Check cache
        if (useCache && this.cache.locations.has(projectId)) {
            const cached = this.cache.locations.get(projectId)!;
            if (Date.now() - cached.time < this.cacheTTL) {
                this.logger.debug('Returning cached locations');
                return cached.data;
            }
        }
        
        this.logger.info('Getting locations', { projectId });
        
        try {
            const response = await this.httpClient.get(
                `/bim360/locations/v2/containers/${projectId}/trees/default`
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get locations: ${response.statusText}`,
                    response.status
                );
            }
            
            const locations = response.data.nodes as LocationNode[] || [];
            
            // Cache results
            if (useCache) {
                this.cache.locations.set(projectId, {
                    data: locations,
                    time: Date.now()
                });
            }
            
            this.logger.info(`Found ${locations.length} locations`, { projectId });
            
            return locations;
            
        } catch (error) {
            this.logger.error('Failed to get locations', { projectId, error });
            throw error;
        }
    }
    
    /**
     * Creates a location node
     */
    public async createLocation(projectId: string, locationData: LocationData): Promise<LocationNode> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        
        // Validate name
        Validator.validate(locationData.name, {
            type: 'string',
            required: true,
            min: 1,
            max: 255
        }, 'name');
        
        this.logger.info('Creating location', {
            projectId,
            name: locationData.name
        });
        
        const payload = {
            name: locationData.name,
            parentId: locationData.parentId || null,
            barcode: locationData.barcode
        };
        
        try {
            const response = await this.httpClient.post(
                `/bim360/locations/v2/containers/${projectId}/trees/default/nodes`,
                payload
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to create location: ${response.statusText}`,
                    response.status
                );
            }
            
            // Clear cache
            this.cache.locations.delete(projectId);
            
            this.logger.info('Location created', {
                projectId,
                locationId: response.data.id
            });
            
            return response.data as LocationNode;
            
        } catch (error) {
            this.logger.error('Failed to create location', {
                projectId,
                name: locationData.name,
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
        this.cache.locations.clear();
        this.cache.users.clear();
        this.logger.info('Cache cleared');
    }
    
    /**
     * Clears cache for specific project
     */
    public clearProjectCache(projectId: string): void {
        this.cache.users.delete(projectId);
        this.cache.locations.delete(projectId);
        
        // Clear issue types for this project
        for (const key of this.cache.issueTypes.keys()) {
            if (key.startsWith(projectId)) {
                this.cache.issueTypes.delete(key);
            }
        }
        
        this.logger.info('Project cache cleared', { projectId });
    }
}

// Create singleton instance
export const bim360Client = new BIM360Client();

// Export default
export default BIM360Client;