/**
 * Model Derivative Client for Autodesk Platform Services
 * Enhanced with validation, retry logic, and progress tracking
 * @module clients/model-derivative-client
 */

import { HTTPClient } from '../core/http-client.js';
import { TranslationError, ValidationError, TimeoutError, NotFoundError } from '../core/errors.js';
import { createLogger, PerformanceLogger } from '../core/logger.js';
import { config } from '../core/config.js';
import { Validator, CommonSchemas } from '../core/validators.js';
import { sleep, withTimeout } from '../utils/index.js';

/**
 * Translation status enumeration
 */
export enum TranslationStatus {
    PENDING = 'pending',
    IN_PROGRESS = 'inprogress',
    SUCCESS = 'success',
    FAILED = 'failed',
    TIMEOUT = 'timeout'
}

/**
 * Output format types
 */
export enum OutputFormat {
    SVF = 'svf',
    SVF2 = 'svf2',
    THUMBNAIL = 'thumbnail',
    STL = 'stl',
    STEP = 'step',
    IGES = 'iges',
    OBJ = 'obj',
    IFC = 'ifc'
}

/**
 * View types
 */
export enum ViewType {
    TWO_D = '2d',
    THREE_D = '3d'
}

/**
 * Translation options interface
 */
export interface TranslationOptions {
    format?: OutputFormat | string;
    views?: string[];
    generateMasterViews?: boolean;
    advanced?: Record<string, any>;
    onProgress?: (progress: TranslationProgress) => void;
    rootFilename?: string;
}

/**
 * Translation progress interface
 */
export interface TranslationProgress {
    status: string;
    progress: string;
    elapsed?: number;
    derivatives?: DerivativeProgress[];
    errors?: string[];
}

/**
 * Derivative progress interface
 */
export interface DerivativeProgress {
    name: string;
    status: string;
    progress?: string;
    outputType: string;
}

/**
 * Active translation tracking interface
 */
interface ActiveTranslation {
    jobId: string;
    status: TranslationStatus;
    startTime: number;
    options: TranslationOptions;
    onProgress?: (progress: TranslationProgress) => void;
    progress?: string;
}

/**
 * Manifest interface
 */
export interface Manifest {
    urn: string;
    status: string;
    progress?: string;
    region?: string;
    version?: string;
    derivatives?: Derivative[];
    statusDetails?: {
        messages?: string[];
    };
}

/**
 * Derivative interface
 */
export interface Derivative {
    name?: string;
    status: string;
    progress?: string;
    outputType: string;
    guid?: string;
    messages?: Array<string | { message: string }>;
    children?: Derivative[];
}

/**
 * Metadata interface
 */
export interface Metadata {
    guid: string;
    type: string;
    role?: string;
    name?: string;
    metadata?: any;
}

/**
 * Object tree interface
 */
export interface ObjectTree {
    guid: string;
    data?: any;
    objects?: any[];
}

/**
 * Properties interface
 */
export interface Properties {
    guid: string;
    data?: {
        collection: any[];
    };
}

/**
 * Translation job response interface
 */
export interface TranslationJob {
    result: string;
    urn: string;
    registerKey?: string[];
}

/**
 * Wait options interface
 */
export interface WaitOptions {
    maxWaitTime?: number;
    checkInterval?: number;
    onProgress?: (progress: TranslationProgress) => void;
}

/**
 * Thumbnail options interface
 */
export interface ThumbnailOptions {
    width?: number;
    height?: number;
    format?: string;
}

/**
 * Enhanced Model Derivative Client
 */
export class ModelDerivativeClient {
    private readonly logger: ReturnType<typeof createLogger>;
    private readonly perfLogger: PerformanceLogger;
    private readonly httpClient: HTTPClient;
    private readonly activeTranslations: Map<string, ActiveTranslation>;

    /**
     * Creates a ModelDerivativeClient instance
     */
    constructor(httpClient?: HTTPClient | null, logger?: ReturnType<typeof createLogger> | null) {
        this.logger = logger || createLogger('ModelDerivativeClient');
        this.perfLogger = new PerformanceLogger(this.logger);
        
        this.httpClient = httpClient || new HTTPClient({
            baseURL: config.get('endpoints.modelDerivative'),
            authProvider: null // Will be set by main client
        });
        
        // Translation tracking
        this.activeTranslations = new Map();
    }

    /**
     * Translates a model to viewable format
     * @throws {TranslationError} If translation fails
     */
    public async translateModel(urn: string, options: TranslationOptions = {}): Promise<TranslationJob> {
        // Validate URN
        Validator.validate(urn, CommonSchemas.urn, 'urn');
        
        const {
            format = config.get('modelDerivative.defaultFormat', 'svf2'),
            views = config.get('modelDerivative.defaultViews', ['2d', '3d']),
            generateMasterViews = true,
            advanced = {},
            onProgress = null
        } = options;
        
        // Validate format
        Validator.validate(format, {
            type: 'string',
            enum: Object.values(OutputFormat)
        }, 'format');
        
        this.logger.info('Starting model translation', {
            urn,
            format,
            views
        });
        
        const payload = {
            input: {
                urn: urn,
                compressedUrn: false,
                rootFilename: options.rootFilename
            },
            output: {
                formats: [{
                    type: format,
                    views: views,
                    ...advanced
                }]
            }
        };
        
        if (generateMasterViews && format === 'svf2') {
            payload.output.formats[0].generateMasterViews = true;
        }
        
        try {
            const response = await this.perfLogger.measure('translate-model', () =>
                this.httpClient.post('/designdata/job', payload)
            );
            
            if (!response.isSuccess()) {
                throw new TranslationError(
                    `Translation failed: ${response.statusText}`,
                    response.status,
                    { urn, response: response.data }
                );
            }
            
            const jobData = response.data as TranslationJob;
            
            // Track translation
            this.activeTranslations.set(urn, {
                jobId: jobData.urn,
                status: TranslationStatus.PENDING,
                startTime: Date.now(),
                options,
                onProgress: onProgress || undefined
            });
            
            this.logger.info('Translation job created', {
                urn,
                result: jobData.result
            });
            
            return jobData;
            
        } catch (error) {
            this.logger.error('Translation request failed', error);
            throw new TranslationError(
                'Failed to start model translation',
                null,
                { urn, originalError: error }
            );
        }
    }
    
    /**
     * Gets manifest for a translated model
     * @throws {NotFoundError} If manifest not found
     */
    public async getManifest(urn: string): Promise<Manifest> {
        Validator.validate(urn, CommonSchemas.urn, 'urn');
        
        this.logger.debug('Getting manifest', { urn });
        
        try {
            const response = await this.httpClient.get(`/designdata/${urn}/manifest`);
            
            if (response.status === 404) {
                throw new NotFoundError(
                    'Manifest not found',
                    'manifest',
                    urn
                );
            }
            
            if (!response.isSuccess()) {
                throw new Error(`Failed to get manifest: ${response.statusText}`);
            }
            
            const manifest = response.data as Manifest;
            
            // Update tracking if exists
            if (this.activeTranslations.has(urn)) {
                const tracking = this.activeTranslations.get(urn)!;
                tracking.status = manifest.status as TranslationStatus;
                tracking.progress = manifest.progress;
            }
            
            return manifest;
            
        } catch (error) {
            this.logger.error('Failed to get manifest', { urn, error });
            throw error;
        }
    }
    
    /**
     * Gets translation progress
     */
    public async getTranslationProgress(urn: string): Promise<TranslationProgress> {
        const manifest = await this.getManifest(urn);
        
        const progress: TranslationProgress = {
            status: manifest.status,
            progress: manifest.progress || '0%',
            derivatives: []
        };
        
        // Parse derivatives progress
        if (manifest.derivatives) {
            progress.derivatives = manifest.derivatives.map(d => ({
                name: d.name || '',
                status: d.status,
                progress: d.progress,
                outputType: d.outputType
            }));
        }
        
        // Check for errors
        if (manifest.status === TranslationStatus.FAILED) {
            progress.errors = this._extractManifestErrors(manifest);
        }
        
        this.logger.debug('Translation progress', { urn, progress });
        
        return progress;
    }
    
    /**
     * Waits for translation to complete
     * @throws {TranslationError|TimeoutError} If translation fails or times out
     */
    public async waitForTranslation(urn: string, options: WaitOptions = {}): Promise<Manifest> {
        const {
            maxWaitTime = config.get('modelDerivative.translationTimeout', 300000),
            checkInterval = config.get('modelDerivative.translationCheckInterval', 2000),
            onProgress = null
        } = options;
        
        Validator.validate(urn, CommonSchemas.urn, 'urn');
        
        this.logger.info('Waiting for translation to complete', {
            urn,
            maxWaitTime,
            checkInterval
        });
        
        const startTime = Date.now();
        let lastProgress: string | null = null;
        let consecutiveFailures = 0;
        const maxConsecutiveFailures = 3;
        
        while (Date.now() - startTime < maxWaitTime) {
            try {
                const manifest = await this.getManifest(urn);
                const progress = manifest.progress || '0%';
                
                // Report progress if changed
                if (progress !== lastProgress) {
                    lastProgress = progress;
                    this.logger.debug(`Translation progress: ${progress}`, { urn });
                    
                    if (onProgress) {
                        onProgress({
                            status: manifest.status,
                            progress,
                            elapsed: Date.now() - startTime
                        });
                    }
                }
                
                // Check status
                if (manifest.status === TranslationStatus.SUCCESS) {
                    this.logger.info('Translation completed successfully', {
                        urn,
                        duration: Date.now() - startTime
                    });
                    
                    // Clean up tracking
                    this.activeTranslations.delete(urn);
                    
                    return manifest;
                }
                
                if (manifest.status === TranslationStatus.FAILED) {
                    const errors = this._extractManifestErrors(manifest);
                    
                    this.logger.error('Translation failed', {
                        urn,
                        errors,
                        duration: Date.now() - startTime
                    });
                    
                    // Clean up tracking
                    this.activeTranslations.delete(urn);
                    
                    throw new TranslationError(
                        `Translation failed: ${errors.join('; ')}`,
                        TranslationStatus.FAILED,
                        { urn, manifest, errors }
                    );
                }
                
                if (manifest.status === TranslationStatus.TIMEOUT) {
                    throw new TranslationError(
                        'Translation timed out on server',
                        TranslationStatus.TIMEOUT,
                        { urn, manifest }
                    );
                }
                
                // Reset consecutive failures on success
                consecutiveFailures = 0;
                
            } catch (error) {
                consecutiveFailures++;
                
                if (consecutiveFailures >= maxConsecutiveFailures) {
                    this.logger.error('Too many consecutive failures checking translation', {
                        urn,
                        failures: consecutiveFailures
                    });
                    throw error;
                }
                
                this.logger.warn('Failed to check translation status', {
                    urn,
                    attempt: consecutiveFailures,
                    error: (error as Error).message
                });
            }
            
            // Wait before next check
            await sleep(checkInterval);
        }
        
        // Timeout reached
        this.logger.error('Translation wait timeout', {
            urn,
            waited: maxWaitTime
        });
        
        throw new TimeoutError(
            `Translation timeout after ${maxWaitTime}ms`,
            maxWaitTime,
            { urn }
        );
    }
    
    /**
     * Gets model metadata
     */
    public async getMetadata(urn: string, guid?: string | null): Promise<Metadata> {
        Validator.validate(urn, CommonSchemas.urn, 'urn');
        
        this.logger.debug('Getting metadata', { urn, guid });
        
        try {
            // Get GUID if not provided
            if (!guid) {
                const manifest = await this.getManifest(urn);
                const viewable = this._findViewable(manifest);
                
                if (!viewable) {
                    throw new NotFoundError(
                        'No viewable derivative found',
                        'viewable',
                        urn
                    );
                }
                
                guid = viewable.guid;
            }
            
            const response = await this.httpClient.get(
                `/designdata/${urn}/metadata/${guid}`
            );
            
            if (!response.isSuccess()) {
                throw new Error(`Failed to get metadata: ${response.statusText}`);
            }
            
            return response.data as Metadata;
            
        } catch (error) {
            this.logger.error('Failed to get metadata', { urn, guid, error });
            throw error;
        }
    }
    
    /**
     * Gets object tree for a model
     */
    public async getObjectTree(
        urn: string, 
        guid?: string | null, 
        options: { forceget?: boolean } = {}
    ): Promise<ObjectTree> {
        Validator.validate(urn, CommonSchemas.urn, 'urn');
        
        const { forceget = false } = options;
        
        this.logger.debug('Getting object tree', { urn, guid, forceget });
        
        try {
            // Get GUID if not provided
            if (!guid) {
                const manifest = await this.getManifest(urn);
                const viewable = this._findViewable(manifest);
                
                if (!viewable) {
                    throw new NotFoundError(
                        'No viewable derivative found',
                        'viewable',
                        urn
                    );
                }
                
                guid = viewable.guid;
            }
            
            const params = forceget ? { forceget: 'true' } : {};
            
            const response = await this.perfLogger.measure('get-object-tree', () =>
                this.httpClient.get(
                    `/designdata/${urn}/metadata/${guid}/objecttree`,
                    { params }
                )
            );
            
            if (!response.isSuccess()) {
                throw new Error(`Failed to get object tree: ${response.statusText}`);
            }
            
            return response.data as ObjectTree;
            
        } catch (error) {
            this.logger.error('Failed to get object tree', { urn, guid, error });
            throw error;
        }
    }
    
    /**
     * Gets properties for objects
     */
    public async getProperties(
        urn: string, 
        guid: string, 
        objectIds: number[] = [], 
        options: { forceget?: boolean } = {}
    ): Promise<Properties> {
        Validator.validate(urn, CommonSchemas.urn, 'urn');
        Validator.validate(guid, { type: 'string', required: true }, 'guid');
        
        const { forceget = false } = options;
        
        this.logger.debug('Getting properties', {
            urn,
            guid,
            objectCount: objectIds.length
        });
        
        try {
            const params: Record<string, any> = {};
            
            if (objectIds.length > 0) {
                params.objectid = objectIds.join(',');
            }
            
            if (forceget) {
                params.forceget = 'true';
            }
            
            const response = await this.httpClient.get(
                `/designdata/${urn}/metadata/${guid}/properties`,
                { params }
            );
            
            if (!response.isSuccess()) {
                throw new Error(`Failed to get properties: ${response.statusText}`);
            }
            
            return response.data as Properties;
            
        } catch (error) {
            this.logger.error('Failed to get properties', {
                urn,
                guid,
                objectIds,
                error
            });
            throw error;
        }
    }
    
    /**
     * Deletes manifest and derivatives
     */
    public async deleteManifest(urn: string): Promise<boolean> {
        Validator.validate(urn, CommonSchemas.urn, 'urn');
        
        this.logger.info('Deleting manifest', { urn });
        
        try {
            const response = await this.httpClient.delete(`/designdata/${urn}/manifest`);
            
            const success = response.isSuccess();
            
            if (success) {
                this.logger.info('Manifest deleted', { urn });
                this.activeTranslations.delete(urn);
            } else {
                this.logger.warn('Failed to delete manifest', {
                    urn,
                    status: response.status
                });
            }
            
            return success;
            
        } catch (error) {
            this.logger.error('Error deleting manifest', { urn, error });
            return false;
        }
    }
    
    /**
     * Gets thumbnail for a model
     */
    public async getThumbnail(urn: string, options: ThumbnailOptions = {}): Promise<Blob> {
        Validator.validate(urn, CommonSchemas.urn, 'urn');
        
        const {
            width = 200,
            height = 200,
            format = 'png'
        } = options;
        
        Validator.validate(width, { type: 'number', min: 1, max: 400 }, 'width');
        Validator.validate(height, { type: 'number', min: 1, max: 400 }, 'height');
        
        this.logger.debug('Getting thumbnail', { urn, width, height });
        
        try {
            const response = await this.httpClient.get(
                `/designdata/${urn}/thumbnail`,
                {
                    params: { width, height },
                    responseType: 'blob'
                }
            );
            
            if (!response.isSuccess()) {
                throw new Error(`Failed to get thumbnail: ${response.statusText}`);
            }
            
            return response.data as Blob;
            
        } catch (error) {
            this.logger.error('Failed to get thumbnail', { urn, error });
            throw error;
        }
    }
    
    /**
     * Gets supported formats
     */
    public async getSupportedFormats(): Promise<any> {
        this.logger.debug('Getting supported formats');
        
        try {
            const response = await this.httpClient.get('/designdata/formats');
            
            if (!response.isSuccess()) {
                throw new Error(`Failed to get formats: ${response.statusText}`);
            }
            
            return response.data;
            
        } catch (error) {
            this.logger.error('Failed to get supported formats', error);
            throw error;
        }
    }
    
    /**
     * Downloads derivative
     */
    public async downloadDerivative(
        urn: string, 
        derivativeUrn: string, 
        options: Record<string, any> = {}
    ): Promise<Blob> {
        Validator.validate(urn, CommonSchemas.urn, 'urn');
        Validator.validate(derivativeUrn, { type: 'string', required: true }, 'derivativeUrn');
        
        this.logger.debug('Downloading derivative', { urn, derivativeUrn });
        
        try {
            const response = await this.httpClient.get(
                `/designdata/${urn}/manifest/${derivativeUrn}`,
                {
                    responseType: 'blob',
                    ...options
                }
            );
            
            if (!response.isSuccess()) {
                throw new Error(`Failed to download derivative: ${response.statusText}`);
            }
            
            return response.data as Blob;
            
        } catch (error) {
            this.logger.error('Failed to download derivative', {
                urn,
                derivativeUrn,
                error
            });
            throw error;
        }
    }
    
    /**
     * Extracts model from composite design
     */
    public async extractModel(urn: string, payload: Record<string, any>): Promise<any> {
        Validator.validate(urn, CommonSchemas.urn, 'urn');
        Validator.validate(payload, { type: 'object', required: true }, 'payload');
        
        this.logger.info('Extracting model', { urn });
        
        try {
            const response = await this.httpClient.post(
                `/designdata/${urn}/extract`,
                payload
            );
            
            if (!response.isSuccess()) {
                throw new Error(`Failed to extract model: ${response.statusText}`);
            }
            
            return response.data;
            
        } catch (error) {
            this.logger.error('Failed to extract model', { urn, error });
            throw error;
        }
    }
    
    // ===========================
    // HELPER METHODS
    // ===========================
    
    /**
     * Finds viewable derivative in manifest
     * @private
     */
    private _findViewable(manifest: Manifest): Derivative | null {
        if (!manifest.derivatives) return null;
        
        return manifest.derivatives.find(d => 
            d.outputType === 'svf' || 
            d.outputType === 'svf2'
        ) || null;
    }
    
    /**
     * Extracts error messages from manifest
     * @private
     */
    private _extractManifestErrors(manifest: Manifest): string[] {
        const errors: string[] = [];
        
        // Check main status message
        if (manifest.statusDetails?.messages) {
            errors.push(...manifest.statusDetails.messages);
        }
        
        // Check derivatives for errors
        if (manifest.derivatives) {
            manifest.derivatives.forEach(d => {
                if (d.status === 'failed' && d.messages) {
                    errors.push(...d.messages.map(m => 
                        typeof m === 'object' ? m.message : m
                    ));
                }
            });
        }
        
        return errors.length > 0 ? errors : ['Unknown error'];
    }
    
    /**
     * Gets active translations
     */
    public getActiveTranslations(): Map<string, ActiveTranslation> {
        return new Map(this.activeTranslations);
    }
    
    /**
     * Cancels active translation tracking
     */
    public cancelTranslation(urn: string): void {
        if (this.activeTranslations.has(urn)) {
            this.activeTranslations.delete(urn);
            this.logger.info('Translation tracking cancelled', { urn });
        }
    }
}

// Create singleton instance
export const modelDerivativeClient = new ModelDerivativeClient();

// Export default
export default ModelDerivativeClient;