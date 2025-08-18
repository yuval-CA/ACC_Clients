/**
 * Design Automation Client for Autodesk Platform Services
 * Enhanced with validation, job tracking, and progress monitoring
 * @module clients/design-automation-client
 */

import { HTTPClient } from '../core/http-client.js';
import { ValidationError, NotFoundError, NetworkError, TimeoutError } from '../core/errors.js';
import { createLogger, PerformanceLogger } from '../core/logger.js';
import { config } from '../core/config.js';
import { Validator, CommonSchemas } from '../core/validators.js';
import { sleep, withTimeout, processInParallel } from '../utils/index.js';

/**
 * WorkItem status enumeration
 */
export enum WorkItemStatus {
    PENDING = 'pending',
    INPROGRESS = 'inprogress',
    SUCCESS = 'success',
    FAILED = 'failed',
    CANCELLED = 'cancelled',
    TIMEOUT = 'timeout'
}

/**
 * Engine types enumeration
 */
export enum EngineType {
    REVIT_2024 = 'Autodesk.Revit+2024',
    REVIT_2023 = 'Autodesk.Revit+2023',
    REVIT_2022 = 'Autodesk.Revit+2022',
    AUTOCAD_2024 = 'Autodesk.AutoCAD+2024',
    AUTOCAD_2023 = 'Autodesk.AutoCAD+2023',
    INVENTOR_2024 = 'Autodesk.Inventor+2024',
    MAX_2024 = 'Autodesk.3dsMax+2024'
}

/**
 * AppBundle options interface
 */
export interface AppBundleOptions {
    id: string;
    engine: string;
    description?: string;
    settings?: Record<string, any>;
    appbundles?: string[];
}

/**
 * Activity options interface
 */
export interface ActivityOptions {
    id: string;
    engine: string;
    commandLine: string[];
    parameters: Record<string, any>;
    settings?: Record<string, any>;
    description?: string;
    appbundles?: string[];
}

/**
 * WorkItem options interface
 */
export interface WorkItemOptions {
    activityId: string;
    arguments: Record<string, any>;
    limitProcessingTimeSec?: number;
    onProgress?: (progress: WorkItemProgress) => void;
    onDownloadProgress?: (progress: ProgressEvent) => void;
    onUploadProgress?: (progress: ProgressEvent) => void;
}

/**
 * WorkItem progress interface
 */
export interface WorkItemProgress {
    status: string;
    progress: string;
    elapsed: number;
    stats?: any;
}

/**
 * Progress event interface
 */
export interface ProgressEvent {
    loaded: number;
    total: number;
    progress: number;
}

/**
 * Active WorkItem tracking interface
 */
interface ActiveWorkItem {
    workItem: any;
    status: string;
    startTime: number;
    activityId: string;
    onProgress?: (progress: WorkItemProgress) => void;
    progress?: string;
    stats?: any;
}

/**
 * Cache entry interface
 */
interface CacheEntry<T> {
    data: T;
    time: number;
}

/**
 * Batch submission result interface
 */
export interface BatchSubmissionResult {
    success: boolean;
    workItem?: any;
    error?: any;
}

/**
 * Enhanced Design Automation Client
 */
export class DesignAutomationClient {
    private readonly logger: ReturnType<typeof createLogger>;
    private readonly perfLogger: PerformanceLogger;
    private readonly httpClient: HTTPClient;
    private readonly activeWorkItems: Map<string, ActiveWorkItem>;
    private readonly cache: {
        appBundles: Map<string, CacheEntry<any>>;
        activities: Map<string, CacheEntry<any>>;
        engines: any | null;
    };
    private readonly cacheTTL: number = 300000; // 5 minutes
    private nickname: string | null = null;

    /**
     * Creates a DesignAutomationClient instance
     */
    constructor(httpClient?: HTTPClient | null, logger?: ReturnType<typeof createLogger> | null) {
        this.logger = logger || createLogger('DesignAutomationClient');
        this.perfLogger = new PerformanceLogger(this.logger);
        
        this.httpClient = httpClient || new HTTPClient({
            baseURL: config.get('endpoints.designAutomation'),
            authProvider: null // Will be set by main client
        });
        
        // WorkItem tracking
        this.activeWorkItems = new Map();
        
        // Cache for frequently accessed data
        this.cache = {
            appBundles: new Map(),
            activities: new Map(),
            engines: null
        };
    }
    
    /**
     * Sets nickname for operations
     */
    public setNickname(nickname: string): DesignAutomationClient {
        Validator.validate(nickname, { 
            type: 'string', 
            required: true,
            min: 1,
            max: 128
        }, 'nickname');
        
        this.nickname = nickname;
        this.logger.info('Nickname set', { nickname });
        
        return this;
    }
    
    /**
     * Gets nickname, using config if not set
     * @private
     */
    private _getNickname(): string {
        return this.nickname || config.get('designAutomation.nickname');
    }
    
    // ===========================
    // APP BUNDLE MANAGEMENT
    // ===========================
    
    /**
     * Creates a new AppBundle
     * @throws {ValidationError|NetworkError} If validation or creation fails
     */
    public async createAppBundle(bundleData: AppBundleOptions): Promise<any> {
        // Validate required fields
        const validatedData = Validator.validateObject(bundleData, {
            id: { type: 'string', required: true, min: 1, max: 128 },
            engine: { type: 'string', required: true },
            description: { type: 'string', required: false, max: 256 },
            settings: { type: 'object', required: false },
            appbundles: { type: 'array', required: false }
        });
        
        this.logger.info('Creating AppBundle', {
            id: validatedData.id,
            engine: validatedData.engine
        });
        
        const payload = {
            id: validatedData.id,
            engine: validatedData.engine,
            description: validatedData.description,
            settings: validatedData.settings,
            appbundles: validatedData.appbundles
        };
        
        try {
            const response = await this.perfLogger.measure('create-appbundle', () =>
                this.httpClient.post('/appbundles', payload)
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to create AppBundle: ${response.statusText}`,
                    response.status
                );
            }
            
            const appBundle = response.data;
            
            // Clear cache
            this.cache.appBundles.clear();
            
            this.logger.info('AppBundle created', {
                id: appBundle.id,
                version: appBundle.version
            });
            
            return appBundle;
            
        } catch (error) {
            this.logger.error('Failed to create AppBundle', {
                id: validatedData.id,
                error
            });
            throw error;
        }
    }
    
    /**
     * Gets AppBundle details
     * @throws {NotFoundError|NetworkError} If bundle not found or request fails
     */
    public async getAppBundle(bundleId: string): Promise<any> {
        Validator.validate(bundleId, { 
            type: 'string', 
            required: true 
        }, 'bundleId');
        
        // Qualify ID if needed
        const qualifiedId = this._qualifyId(bundleId, 'appbundles');
        
        // Check cache
        if (this.cache.appBundles.has(qualifiedId)) {
            const cached = this.cache.appBundles.get(qualifiedId)!;
            if (Date.now() - cached.time < this.cacheTTL) {
                this.logger.debug('Returning cached AppBundle', { bundleId: qualifiedId });
                return cached.data;
            }
        }
        
        this.logger.debug('Getting AppBundle', { bundleId: qualifiedId });
        
        try {
            const response = await this.httpClient.get(`/appbundles/${encodeURIComponent(qualifiedId)}`);
            
            if (response.status === 404) {
                throw new NotFoundError(
                    'AppBundle not found',
                    'appbundle',
                    bundleId
                );
            }
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get AppBundle: ${response.statusText}`,
                    response.status
                );
            }
            
            const appBundle = response.data;
            
            // Cache result
            this.cache.appBundles.set(qualifiedId, {
                data: appBundle,
                time: Date.now()
            });
            
            return appBundle;
            
        } catch (error) {
            this.logger.error('Failed to get AppBundle', { bundleId, error });
            throw error;
        }
    }
    
    /**
     * Lists all AppBundles
     */
    public async listAppBundles(options: { page?: string | null; useCache?: boolean } = {}): Promise<any> {
        const { 
            page = null,
            useCache = true 
        } = options;
        
        this.logger.info('Listing AppBundles', { page });
        
        try {
            const params: Record<string, any> = {};
            if (page) {
                params.page = page;
            }
            
            const response = await this.perfLogger.measure('list-appbundles', () =>
                this.httpClient.get('/appbundles', { params })
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to list AppBundles: ${response.statusText}`,
                    response.status
                );
            }
            
            const result = response.data;
            
            this.logger.info(`Found ${result.data?.length || 0} AppBundles`);
            
            return result;
            
        } catch (error) {
            this.logger.error('Failed to list AppBundles', error);
            throw error;
        }
    }
    
    /**
     * Creates AppBundle alias
     */
    public async createAppBundleAlias(appBundleId: string, alias: string, version: number): Promise<any> {
        Validator.validate(appBundleId, { 
            type: 'string', 
            required: true 
        }, 'appBundleId');
        
        Validator.validate(alias, { 
            type: 'string', 
            required: true,
            min: 1,
            max: 128
        }, 'alias');
        
        Validator.validate(version, { 
            type: 'number', 
            required: true,
            min: 1
        }, 'version');
        
        const qualifiedId = this._qualifyId(appBundleId, 'appbundles');
        
        this.logger.info('Creating AppBundle alias', {
            appBundleId: qualifiedId,
            alias,
            version
        });
        
        const payload = {
            version: version,
            id: alias
        };
        
        try {
            const response = await this.httpClient.post(
                `/appbundles/${encodeURIComponent(qualifiedId)}/aliases`,
                payload
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to create alias: ${response.statusText}`,
                    response.status
                );
            }
            
            this.logger.info('AppBundle alias created', {
                appBundleId: qualifiedId,
                alias
            });
            
            return response.data;
            
        } catch (error) {
            this.logger.error('Failed to create AppBundle alias', {
                appBundleId,
                alias,
                error
            });
            throw error;
        }
    }
    
    /**
     * Deletes an AppBundle
     */
    public async deleteAppBundle(bundleId: string): Promise<boolean> {
        Validator.validate(bundleId, { 
            type: 'string', 
            required: true 
        }, 'bundleId');
        
        const qualifiedId = this._qualifyId(bundleId, 'appbundles');
        
        this.logger.info('Deleting AppBundle', { bundleId: qualifiedId });
        
        try {
            const response = await this.httpClient.delete(
                `/appbundles/${encodeURIComponent(qualifiedId)}`
            );
            
            const success = response.isSuccess();
            
            if (success) {
                // Clear cache
                this.cache.appBundles.delete(qualifiedId);
                this.logger.info('AppBundle deleted', { bundleId: qualifiedId });
            } else {
                this.logger.warn('Failed to delete AppBundle', {
                    bundleId: qualifiedId,
                    status: response.status
                });
            }
            
            return success;
            
        } catch (error) {
            this.logger.error('Error deleting AppBundle', { bundleId, error });
            return false;
        }
    }
    
    /**
     * Uploads AppBundle package
     */
    public async uploadAppBundle(
        bundleId: string, 
        uploadUrl: string, 
        file: File | Blob | ArrayBuffer, 
        options: { onProgress?: (progress: ProgressEvent) => void } = {}
    ): Promise<any> {
        Validator.validate(bundleId, { 
            type: 'string', 
            required: true 
        }, 'bundleId');
        
        Validator.validate(uploadUrl, { 
            type: 'url', 
            required: true 
        }, 'uploadUrl');
        
        const { onProgress = null } = options;
        
        this.logger.info('Uploading AppBundle package', {
            bundleId,
            fileSize: (file as any).size || (file as any).byteLength || (file as ArrayBuffer).byteLength
        });
        
        try {
            const response = await this.perfLogger.measure('upload-appbundle', () =>
                this._uploadFile(uploadUrl, file, onProgress)
            );
            
            this.logger.info('AppBundle package uploaded', { bundleId });
            
            return response;
            
        } catch (error) {
            this.logger.error('Failed to upload AppBundle package', {
                bundleId,
                error
            });
            throw error;
        }
    }
    
    // ===========================
    // ACTIVITY MANAGEMENT
    // ===========================
    
    /**
     * Creates a new Activity
     * @throws {ValidationError|NetworkError} If validation or creation fails
     */
    public async createActivity(activityData: ActivityOptions): Promise<any> {
        // Validate required fields
        const validatedData = Validator.validateObject(activityData, {
            id: { type: 'string', required: true, min: 1, max: 128 },
            engine: { type: 'string', required: true },
            commandLine: { type: 'array', required: true },
            parameters: { type: 'object', required: true },
            settings: { type: 'object', required: false },
            description: { type: 'string', required: false, max: 256 },
            appbundles: { type: 'array', required: false }
        });
        
        this.logger.info('Creating Activity', {
            id: validatedData.id,
            engine: validatedData.engine
        });
        
        const payload = {
            id: validatedData.id,
            engine: validatedData.engine,
            commandLine: validatedData.commandLine,
            parameters: validatedData.parameters,
            settings: validatedData.settings,
            description: validatedData.description,
            appbundles: validatedData.appbundles
        };
        
        try {
            const response = await this.perfLogger.measure('create-activity', () =>
                this.httpClient.post('/activities', payload)
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to create Activity: ${response.statusText}`,
                    response.status
                );
            }
            
            const activity = response.data;
            
            // Clear cache
            this.cache.activities.clear();
            
            this.logger.info('Activity created', {
                id: activity.id,
                version: activity.version
            });
            
            return activity;
            
        } catch (error) {
            this.logger.error('Failed to create Activity', {
                id: validatedData.id,
                error
            });
            throw error;
        }
    }
    
    /**
     * Gets Activity details
     * @throws {NotFoundError|NetworkError} If activity not found or request fails
     */
    public async getActivity(activityId: string): Promise<any> {
        Validator.validate(activityId, { 
            type: 'string', 
            required: true 
        }, 'activityId');
        
        // Qualify ID if needed
        const qualifiedId = this._qualifyId(activityId, 'activities');
        
        // Check cache
        if (this.cache.activities.has(qualifiedId)) {
            const cached = this.cache.activities.get(qualifiedId)!;
            if (Date.now() - cached.time < this.cacheTTL) {
                this.logger.debug('Returning cached Activity', { activityId: qualifiedId });
                return cached.data;
            }
        }
        
        this.logger.debug('Getting Activity', { activityId: qualifiedId });
        
        try {
            const response = await this.httpClient.get(`/activities/${encodeURIComponent(qualifiedId)}`);
            
            if (response.status === 404) {
                throw new NotFoundError(
                    'Activity not found',
                    'activity',
                    activityId
                );
            }
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get Activity: ${response.statusText}`,
                    response.status
                );
            }
            
            const activity = response.data;
            
            // Cache result
            this.cache.activities.set(qualifiedId, {
                data: activity,
                time: Date.now()
            });
            
            return activity;
            
        } catch (error) {
            this.logger.error('Failed to get Activity', { activityId, error });
            throw error;
        }
    }
    
    /**
     * Lists all Activities
     */
    public async listActivities(options: { page?: string | null; useCache?: boolean } = {}): Promise<any> {
        const { 
            page = null,
            useCache = true 
        } = options;
        
        this.logger.info('Listing Activities', { page });
        
        try {
            const params: Record<string, any> = {};
            if (page) {
                params.page = page;
            }
            
            const response = await this.perfLogger.measure('list-activities', () =>
                this.httpClient.get('/activities', { params })
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to list Activities: ${response.statusText}`,
                    response.status
                );
            }
            
            const result = response.data;
            
            this.logger.info(`Found ${result.data?.length || 0} Activities`);
            
            return result;
            
        } catch (error) {
            this.logger.error('Failed to list Activities', error);
            throw error;
        }
    }
    
    /**
     * Creates Activity alias
     */
    public async createActivityAlias(activityId: string, alias: string, version: number): Promise<any> {
        Validator.validate(activityId, { 
            type: 'string', 
            required: true 
        }, 'activityId');
        
        Validator.validate(alias, { 
            type: 'string', 
            required: true,
            min: 1,
            max: 128
        }, 'alias');
        
        Validator.validate(version, { 
            type: 'number', 
            required: true,
            min: 1
        }, 'version');
        
        const qualifiedId = this._qualifyId(activityId, 'activities');
        
        this.logger.info('Creating Activity alias', {
            activityId: qualifiedId,
            alias,
            version
        });
        
        const payload = {
            version: version,
            id: alias
        };
        
        try {
            const response = await this.httpClient.post(
                `/activities/${encodeURIComponent(qualifiedId)}/aliases`,
                payload
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to create alias: ${response.statusText}`,
                    response.status
                );
            }
            
            this.logger.info('Activity alias created', {
                activityId: qualifiedId,
                alias
            });
            
            return response.data;
            
        } catch (error) {
            this.logger.error('Failed to create Activity alias', {
                activityId,
                alias,
                error
            });
            throw error;
        }
    }
    
    /**
     * Updates an Activity
     */
    public async updateActivity(activityId: string, updates: Partial<ActivityOptions>): Promise<any> {
        Validator.validate(activityId, { 
            type: 'string', 
            required: true 
        }, 'activityId');
        
        const qualifiedId = this._qualifyId(activityId, 'activities');
        
        this.logger.info('Updating Activity', {
            activityId: qualifiedId,
            updates: Object.keys(updates)
        });
        
        try {
            const response = await this.httpClient.patch(
                `/activities/${encodeURIComponent(qualifiedId)}`,
                updates
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to update Activity: ${response.statusText}`,
                    response.status
                );
            }
            
            // Clear cache
            this.cache.activities.delete(qualifiedId);
            
            this.logger.info('Activity updated', { activityId: qualifiedId });
            
            return response.data;
            
        } catch (error) {
            this.logger.error('Failed to update Activity', {
                activityId,
                error
            });
            throw error;
        }
    }
    
    /**
     * Deletes an Activity
     */
    public async deleteActivity(activityId: string): Promise<boolean> {
        Validator.validate(activityId, { 
            type: 'string', 
            required: true 
        }, 'activityId');
        
        const qualifiedId = this._qualifyId(activityId, 'activities');
        
        this.logger.info('Deleting Activity', { activityId: qualifiedId });
        
        try {
            const response = await this.httpClient.delete(
                `/activities/${encodeURIComponent(qualifiedId)}`
            );
            
            const success = response.isSuccess();
            
            if (success) {
                // Clear cache
                this.cache.activities.delete(qualifiedId);
                this.logger.info('Activity deleted', { activityId: qualifiedId });
            } else {
                this.logger.warn('Failed to delete Activity', {
                    activityId: qualifiedId,
                    status: response.status
                });
            }
            
            return success;
            
        } catch (error) {
            this.logger.error('Error deleting Activity', { activityId, error });
            return false;
        }
    }
    
    // ===========================
    // WORKITEM MANAGEMENT
    // ===========================
    
    /**
     * Creates and submits a WorkItem
     * @throws {ValidationError|NetworkError} If validation or submission fails
     */
    public async createWorkItem(workItemData: WorkItemOptions): Promise<any> {
        // Validate required fields
        const validatedData = Validator.validateObject(workItemData, {
            activityId: { type: 'string', required: true },
            arguments: { type: 'object', required: true },
            limitProcessingTimeSec: { type: 'number', required: false, min: 1, max: 10800 }
        });
        
        // Qualify activity ID if needed
        const qualifiedActivityId = this._qualifyId(validatedData.activityId, 'activities');
        
        this.logger.info('Creating WorkItem', {
            activityId: qualifiedActivityId,
            arguments: Object.keys(validatedData.arguments)
        });
        
        const payload: any = {
            activityId: qualifiedActivityId,
            arguments: validatedData.arguments
        };
        
        if (validatedData.limitProcessingTimeSec) {
            payload.limitProcessingTimeSec = validatedData.limitProcessingTimeSec;
        }
        
        try {
            const response = await this.perfLogger.measure('create-workitem', () =>
                this.httpClient.post('/workitems', payload)
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to create WorkItem: ${response.statusText}`,
                    response.status
                );
            }
            
            const workItem = response.data;
            
            // Track WorkItem
            this.activeWorkItems.set(workItem.id, {
                workItem,
                status: workItem.status,
                startTime: Date.now(),
                activityId: qualifiedActivityId,
                onProgress: workItemData.onProgress
            });
            
            this.logger.info('WorkItem created', {
                id: workItem.id,
                status: workItem.status
            });
            
            return workItem;
            
        } catch (error) {
            this.logger.error('Failed to create WorkItem', {
                activityId: qualifiedActivityId,
                error
            });
            throw error;
        }
    }
    
    /**
     * Gets WorkItem status
     * @throws {NotFoundError|NetworkError} If WorkItem not found or request fails
     */
    public async getWorkItemStatus(workItemId: string): Promise<any> {
        Validator.validate(workItemId, { 
            type: 'string', 
            required: true 
        }, 'workItemId');
        
        this.logger.debug('Getting WorkItem status', { workItemId });
        
        try {
            const response = await this.httpClient.get(`/workitems/${workItemId}`);
            
            if (response.status === 404) {
                throw new NotFoundError(
                    'WorkItem not found',
                    'workitem',
                    workItemId
                );
            }
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get WorkItem status: ${response.statusText}`,
                    response.status
                );
            }
            
            const workItem = response.data;
            
            // Update tracking if exists
            if (this.activeWorkItems.has(workItemId)) {
                const tracking = this.activeWorkItems.get(workItemId)!;
                tracking.status = workItem.status;
                tracking.progress = workItem.progress;
                tracking.stats = workItem.stats;
            }
            
            return workItem;
            
        } catch (error) {
            this.logger.error('Failed to get WorkItem status', { workItemId, error });
            throw error;
        }
    }
    
    /**
     * Waits for WorkItem completion
     * @throws {TimeoutError|NetworkError} If timeout or request fails
     */
    public async waitForWorkItem(
        workItemId: string, 
        options: { maxWaitTime?: number; checkInterval?: number; onProgress?: (progress: WorkItemProgress) => void } = {}
    ): Promise<any> {
        const {
            maxWaitTime = config.get('designAutomation.workItemTimeout', 600000),
            checkInterval = config.get('designAutomation.workItemCheckInterval', 2000),
            onProgress = null
        } = options;
        
        Validator.validate(workItemId, { 
            type: 'string', 
            required: true 
        }, 'workItemId');
        
        this.logger.info('Waiting for WorkItem completion', {
            workItemId,
            maxWaitTime,
            checkInterval
        });
        
        const startTime = Date.now();
        let lastProgress: string | null = null;
        let consecutiveFailures = 0;
        const maxConsecutiveFailures = 3;
        
        while (Date.now() - startTime < maxWaitTime) {
            try {
                const workItem = await this.getWorkItemStatus(workItemId);
                const progress = workItem.progress || '0%';
                
                // Report progress if changed
                if (progress !== lastProgress) {
                    lastProgress = progress;
                    this.logger.debug(`WorkItem progress: ${progress}`, { workItemId });
                    
                    if (onProgress) {
                        onProgress({
                            status: workItem.status,
                            progress,
                            elapsed: Date.now() - startTime,
                            stats: workItem.stats
                        });
                    }
                }
                
                // Check final statuses
                if (workItem.status === WorkItemStatus.SUCCESS) {
                    this.logger.info('WorkItem completed successfully', {
                        workItemId,
                        duration: Date.now() - startTime,
                        stats: workItem.stats
                    });
                    
                    // Clean up tracking
                    this.activeWorkItems.delete(workItemId);
                    
                    return workItem;
                }
                
                if (workItem.status === WorkItemStatus.FAILED) {
                    this.logger.error('WorkItem failed', {
                        workItemId,
                        reportUrl: workItem.reportUrl,
                        duration: Date.now() - startTime
                    });
                    
                    // Clean up tracking
                    this.activeWorkItems.delete(workItemId);
                    
                    throw new NetworkError(
                        `WorkItem failed: ${workItem.status}`,
                        null,
                        { workItemId, workItem }
                    );
                }
                
                if (workItem.status === WorkItemStatus.CANCELLED) {
                    this.logger.warn('WorkItem cancelled', { workItemId });
                    
                    // Clean up tracking
                    this.activeWorkItems.delete(workItemId);
                    
                    return workItem;
                }
                
                if (workItem.status === WorkItemStatus.TIMEOUT) {
                    throw new TimeoutError(
                        'WorkItem timed out on server',
                        null,
                        { workItemId, workItem }
                    );
                }
                
                // Reset consecutive failures on success
                consecutiveFailures = 0;
                
            } catch (error) {
                consecutiveFailures++;
                
                if (consecutiveFailures >= maxConsecutiveFailures) {
                    this.logger.error('Too many consecutive failures checking WorkItem', {
                        workItemId,
                        failures: consecutiveFailures
                    });
                    throw error;
                }
                
                this.logger.warn('Failed to check WorkItem status', {
                    workItemId,
                    attempt: consecutiveFailures,
                    error: (error as Error).message
                });
            }
            
            // Wait before next check
            await sleep(checkInterval);
        }
        
        // Timeout reached
        this.logger.error('WorkItem wait timeout', {
            workItemId,
            waited: maxWaitTime
        });
        
        throw new TimeoutError(
            `WorkItem timeout after ${maxWaitTime}ms`,
            maxWaitTime,
            { workItemId }
        );
    }
    
    /**
     * Cancels a WorkItem
     */
    public async cancelWorkItem(workItemId: string): Promise<boolean> {
        Validator.validate(workItemId, { 
            type: 'string', 
            required: true 
        }, 'workItemId');
        
        this.logger.info('Cancelling WorkItem', { workItemId });
        
        try {
            const response = await this.httpClient.delete(`/workitems/${workItemId}`);
            
            const success = response.isSuccess();
            
            if (success) {
                // Clean up tracking
                this.activeWorkItems.delete(workItemId);
                this.logger.info('WorkItem cancelled', { workItemId });
            } else {
                this.logger.warn('Failed to cancel WorkItem', {
                    workItemId,
                    status: response.status
                });
            }
            
            return success;
            
        } catch (error) {
            this.logger.error('Error cancelling WorkItem', { workItemId, error });
            return false;
        }
    }
    
    /**
     * Gets WorkItem report
     */
    public async getWorkItemReport(reportUrl: string): Promise<string> {
        Validator.validate(reportUrl, { 
            type: 'url', 
            required: true 
        }, 'reportUrl');
        
        this.logger.debug('Getting WorkItem report', { reportUrl });
        
        try {
            const response = await this.httpClient.get(reportUrl, {
                responseType: 'text',
                baseURL: null // Use full URL
            });
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get report: ${response.statusText}`,
                    response.status
                );
            }
            
            return response.data;
            
        } catch (error) {
            this.logger.error('Failed to get WorkItem report', { reportUrl, error });
            throw error;
        }
    }
    
    /**
     * Batch submits multiple WorkItems
     */
    public async batchSubmitWorkItems(
        workItems: WorkItemOptions[], 
        options: { concurrency?: number } = {}
    ): Promise<BatchSubmissionResult[]> {
        const { concurrency = 5 } = options;
        
        this.logger.info('Batch submitting WorkItems', {
            count: workItems.length,
            concurrency
        });
        
        const results = await processInParallel(
            workItems,
            async (workItem) => {
                try {
                    const result = await this.createWorkItem(workItem);
                    return { success: true, workItem: result };
                } catch (error) {
                    this.logger.error('Batch submission failed for WorkItem', {
                        activityId: workItem.activityId,
                        error
                    });
                    return { success: false, error };
                }
            },
            concurrency
        );
        
        const succeeded = results.filter(r => r.success).length;
        const failed = results.filter(r => !r.success).length;
        
        this.logger.info('Batch submission completed', {
            succeeded,
            failed
        });
        
        return results;
    }
    
    // ===========================
    // ENGINE MANAGEMENT
    // ===========================
    
    /**
     * Gets available engines
     */
    public async getEngines(options: { useCache?: boolean } = {}): Promise<any> {
        const { useCache = true } = options;
        
        // Check cache
        if (useCache && this.cache.engines) {
            this.logger.debug('Returning cached engines');
            return this.cache.engines;
        }
        
        this.logger.info('Getting available engines');
        
        try {
            const response = await this.perfLogger.measure('get-engines', () =>
                this.httpClient.get('/engines')
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get engines: ${response.statusText}`,
                    response.status
                );
            }
            
            const engines = response.data;
            
            // Cache results
            if (useCache) {
                this.cache.engines = engines;
            }
            
            this.logger.info(`Found ${engines.data?.length || 0} engines`);
            
            return engines;
            
        } catch (error) {
            this.logger.error('Failed to get engines', error);
            throw error;
        }
    }
    
    /**
     * Gets statistics
     */
    public async getStatistics(): Promise<any> {
        this.logger.info('Getting statistics');
        
        try {
            const response = await this.httpClient.get('/stats');
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get statistics: ${response.statusText}`,
                    response.status
                );
            }
            
            return response.data;
            
        } catch (error) {
            this.logger.error('Failed to get statistics', error);
            throw error;
        }
    }
    
    // ===========================
    // HELPER METHODS
    // ===========================
    
    /**
     * Qualifies an ID with nickname
     * @private
     */
    private _qualifyId(id: string, type: string): string {
        // Check if already qualified
        if (id.includes('.') && id.includes('+')) {
            return id;
        }
        
        const nickname = this._getNickname();
        if (!nickname) {
            throw new ValidationError('Nickname is required for unqualified IDs');
        }
        
        // Format: nickname.id+alias
        const parts = id.split('+');
        const baseId = parts[0];
        const alias = parts[1] || '$LATEST';
        
        return `${nickname}.${baseId}+${alias}`;
    }
    
    /**
     * Uploads file to signed URL
     * @private
     */
    private async _uploadFile(
        uploadUrl: string, 
        file: File | Blob | ArrayBuffer, 
        onProgress: ((progress: ProgressEvent) => void) | null = null
    ): Promise<any> {
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            
            // Progress tracking
            if (onProgress) {
                xhr.upload.addEventListener('progress', (event) => {
                    if (event.lengthComputable) {
                        const progress = (event.loaded / event.total) * 100;
                        onProgress({
                            loaded: event.loaded,
                            total: event.total,
                            progress
                        });
                    }
                });
            }
            
            // Success handler
            xhr.addEventListener('load', () => {
                if (xhr.status >= 200 && xhr.status < 300) {
                    resolve({
                        status: xhr.status,
                        data: xhr.response
                    });
                } else {
                    reject(new NetworkError(
                        `Upload failed: ${xhr.status}`,
                        xhr.status
                    ));
                }
            });
            
            // Error handler
            xhr.addEventListener('error', () => {
                reject(new NetworkError('Upload failed'));
            });
            
            xhr.open('PUT', uploadUrl);
            xhr.send(file as XMLHttpRequestBodyInit);
        });
    }
    
    /**
     * Gets active WorkItems
     */
    public getActiveWorkItems(): Map<string, ActiveWorkItem> {
        return new Map(this.activeWorkItems);
    }
    
    /**
     * Clears all caches
     */
    public clearCache(): void {
        this.cache.appBundles.clear();
        this.cache.activities.clear();
        this.cache.engines = null;
        this.logger.info('Cache cleared');
    }
}

// Create singleton instance
export const designAutomationClient = new DesignAutomationClient();

// Export default
export default DesignAutomationClient;