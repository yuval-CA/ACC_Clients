/**
 * Viewer Client for Autodesk Platform Services
 * Enhanced with validation, error handling, and event management
 * @module clients/viewer-client
 */

/**
 * This file is a comprehensive Autodesk Viewer Client wrapper for the Autodesk Platform Services 
 * (formerly Forge) Viewer. It provides:
 * 
 * Core Functionality:
 * - Initializes and manages the Autodesk Viewer environment
 * - Loads 3D models from URNs (Uniform Resource Names)
 * - Handles viewer instances and document loading
 * - Manages viewer state and model operations
 * 
 * Key Features:
 * - Error Handling: Custom error types (ViewerError, ValidationError, TimeoutError)
 * - Logging: Performance monitoring and debug logging
 * - Validation: Input validation using schemas
 * - Event Management: Comprehensive event handling system
 * - State Management: Tracks loading state, selections, camera, and loaded models
 * 
 * Main Operations:
 * - Model loading and visualization
 * - Element selection, isolation, showing/hiding
 * - Property querying (single and bulk)
 * - Camera control and navigation
 * - Theming and coloring
 * - Extension management
 * - Screenshot capture
 * - Search functionality
 * 
 * Architecture:
 * - Uses ES6 modules with proper imports/exports
 * - Implements singleton pattern for reuse
 * - Promise-based async operations with timeout handling
 * - Comprehensive JSDoc documentation
 * 
 * This is a legitimate defensive wrapper around the Autodesk Viewer SDK, providing enhanced 
 * error handling, logging, and convenience methods for 3D model visualization in web applications.
 */

import { ViewerError, ValidationError, TimeoutError } from '../core/errors.js';
import { createLogger, PerformanceLogger } from '../core/logger.js';
import { config } from '../core/config.js';
import { Validator, CommonSchemas } from '../core/validators.js';
import { withTimeout } from '../utils/index.js';
import { HTTPClient } from '../core/http-client.js';

/**
 * Viewer event types enumeration
 */
export enum ViewerEvents {
    SELECTION_CHANGED = 'selection',
    GEOMETRY_LOADED = 'geometry-loaded',
    OBJECT_TREE_CREATED = 'object-tree-created',
    MODEL_ROOT_LOADED = 'model-root-loaded',
    TEXTURES_LOADED = 'textures-loaded',
    EXTENSION_LOADED = 'extension-loaded',
    EXTENSION_UNLOADED = 'extension-unloaded',
    CAMERA_CHANGE = 'camera-change',
    VIEWER_RESIZE = 'viewer-resize',
    RENDER_PRESENTED = 'render-presented',
    PROGRESS_UPDATE = 'progress-update',
    ERROR = 'error'
}

/**
 * Viewer configuration interface
 */
export interface ViewerConfig {
    extensions?: string[];
    startOnInitialize?: boolean;
    theme?: string;
    navigationTools?: Record<string, any>;
    settings?: Record<string, any>;
}

/**
 * Load options interface
 */
export interface LoadOptions {
    viewable?: any;
    waitForGeometry?: boolean;
    timeout?: number;
    onProgress?: (event: any) => void;
    onSuccess?: (doc: any) => void;
    onError?: (error: Error) => void;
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
 * Initialization options interface
 */
export interface InitializationOptions {
    env?: string;
    api?: string;
    language?: string;
    getAccessToken: (callback: (token: string, expire: number) => void) => void;
}

/**
 * Screenshot options interface
 */
export interface ScreenshotOptions {
    width?: number;
    height?: number;
    format?: string;
}

/**
 * Search options interface
 */
export interface SearchOptions {
    caseSensitive?: boolean;
    exactMatch?: boolean;
}

/**
 * Loaded model information interface
 */
interface LoadedModel {
    model: any;
    document: any;
    viewable: any;
    loadedAt: Date;
}

/**
 * Viewer state interface
 */
interface ViewerState {
    isLoading: boolean;
    currentUrn: string | null;
    loadedModels: Map<string, LoadedModel>;
    selection: number[];
    camera: any;
}

/**
 * Color interface for theming
 */
export interface Color {
    r?: number;
    g?: number;
    b?: number;
    a?: number;
    x?: number;
    y?: number;
    z?: number;
    w?: number;
}

/**
 * Properties result interface
 */
export interface PropertiesResult {
    dbId: number;
    properties: Array<{
        displayName: string;
        displayValue: string;
        displayCategory: string;
        attributeName: string;
        type: number;
        units: string;
        hidden: boolean;
        precision: number;
    }>;
    externalId?: string;
    name?: string;
}

/**
 * Enhanced Viewer Client for Forge Viewer operations
 */
export class ViewerClient {
    private readonly logger: ReturnType<typeof createLogger>;
    private readonly perfLogger: PerformanceLogger;
    private httpClient: HTTPClient | null;
    private viewer: any = null;
    private document: any = null;
    private model: any = null;
    private viewerContainer: HTMLElement | null = null;
    private initialized: boolean = false;
    private readonly extensions: Map<string, any>;
    private readonly eventHandlers: Map<string, Set<Function>>;
    private state: ViewerState;

    /**
     * Creates a ViewerClient instance
     */
    constructor(httpClient?: HTTPClient | null, logger?: ReturnType<typeof createLogger> | null) {
        this.httpClient = httpClient || null;
        this.logger = logger || createLogger('ViewerClient');
        this.perfLogger = new PerformanceLogger(this.logger);
        
        this.extensions = new Map();
        this.eventHandlers = new Map();
        
        // Viewer state
        this.state = {
            isLoading: false,
            currentUrn: null,
            loadedModels: new Map(),
            selection: [],
            camera: null
        };
    }

    /**
     * Initializes Autodesk Viewer environment
     * @throws {ViewerError} If initialization fails
     */
    public async initialize(options: InitializationOptions): Promise<void> {
        if (this.initialized) {
            this.logger.debug('Viewer already initialized');
            return;
        }

        const defaultOptions: InitializationOptions = {
            env: config.get('viewer.env', 'AutodeskProduction'),
            api: config.get('viewer.api', 'derivativeV2'),
            language: config.get('viewer.language', 'en'),
            getAccessToken: options.getAccessToken
        };

        const initOptions = { ...defaultOptions, ...options };
        
        // Validate access token callback
        if (!initOptions.getAccessToken) {
            throw new ValidationError('Access token callback is required for viewer initialization');
        }

        this.logger.info('Initializing viewer environment', {
            env: initOptions.env,
            api: initOptions.api
        });

        try {
            await this.perfLogger.measure('viewer-init', async () => {
                await new Promise<void>((resolve, reject) => {
                    if (typeof (window as any).Autodesk === 'undefined') {
                        reject(new ViewerError('Autodesk Viewer library not loaded'));
                        return;
                    }

                    (window as any).Autodesk.Viewing.Initializer(initOptions, () => {
                        this.initialized = true;
                        this.logger.info('Viewer environment initialized');
                        resolve();
                    }, (error: any) => {
                        reject(new ViewerError('Viewer initialization failed', error));
                    });
                });
            });
        } catch (error) {
            this.logger.error('Viewer initialization error', error);
            throw error;
        }
    }

    /**
     * Creates viewer instance
     * @throws {ViewerError} If creation fails
     */
    public createViewer(container: string | HTMLElement, config: ViewerConfig = {}): any {
        if (!this.initialized) {
            throw new ViewerError('Viewer not initialized. Call initialize() first.');
        }

        // Get container element
        this.viewerContainer = typeof container === 'string' 
            ? document.getElementById(container) 
            : container;

        if (!this.viewerContainer) {
            throw new ValidationError('Viewer container not found');
        }

        const defaultConfig: ViewerConfig = {
            extensions: config.extensions || config.get('viewer.extensions', []),
            startOnInitialize: config.startOnInitialize ?? config.get('viewer.startOnInitialize', true),
            theme: config.theme || config.get('viewer.theme', 'light'),
            ...config
        };

        this.logger.info('Creating viewer instance', {
            containerId: this.viewerContainer.id,
            extensions: defaultConfig.extensions
        });

        try {
            // Create viewer
            this.viewer = new (window as any).Autodesk.Viewing.GuiViewer3D(
                this.viewerContainer, 
                defaultConfig
            );

            if (defaultConfig.startOnInitialize) {
                const result = this.viewer.start();
                if (result !== 0) {
                    throw new ViewerError(`Viewer start failed with code: ${result}`);
                }
            }

            // Load extensions
            if (defaultConfig.extensions?.length) {
                defaultConfig.extensions.forEach(ext => {
                    this.loadExtension(ext).catch(err => {
                        this.logger.warn(`Failed to load extension: ${ext}`, err);
                    });
                });
            }

            // Setup default event handlers
            this._setupDefaultEventHandlers();

            this.logger.info('Viewer instance created successfully');
            return this.viewer;

        } catch (error) {
            this.logger.error('Failed to create viewer', error);
            throw new ViewerError('Viewer creation failed', null, { originalError: error });
        }
    }

    /**
     * Loads document from URN
     * @throws {ViewerError} If loading fails
     */
    public async loadDocument(urn: string, options: LoadOptions = {}): Promise<any> {
        // Validate URN
        Validator.validate(urn, CommonSchemas.urn, 'urn');
        
        const { 
            onSuccess = null, 
            onError = null,
            timeout = 30000 
        } = options;

        this.logger.info('Loading document', { urn });
        this.state.isLoading = true;
        this.state.currentUrn = urn;

        try {
            const document = await withTimeout(
                this.perfLogger.measure('document-load', () => 
                    new Promise((resolve, reject) => {
                        (window as any).Autodesk.Viewing.Document.load(
                            urn,
                            (doc: any) => {
                                this.document = doc;
                                this.logger.info('Document loaded successfully', { urn });
                                if (onSuccess) onSuccess(doc);
                                resolve(doc);
                            },
                            (errorCode: string, errorMsg: string) => {
                                const error = new ViewerError(
                                    `Document load failed: ${errorMsg}`,
                                    errorCode,
                                    { urn }
                                );
                                this.logger.error('Document load failed', error);
                                if (onError) onError(error);
                                reject(error);
                            }
                        );
                    })
                ),
                timeout,
                `Document load timeout after ${timeout}ms`
            );

            return document;
        } finally {
            this.state.isLoading = false;
        }
    }

    /**
     * Loads viewable from document
     * @throws {ViewerError} If loading fails
     */
    public async loadViewable(document: any, options: LoadOptions = {}): Promise<any> {
        if (!this.viewer) {
            throw new ViewerError('Viewer not created. Call createViewer() first.');
        }

        const {
            viewable = null,
            waitForGeometry = true,
            timeout = 30000,
            onProgress = null
        } = options;

        try {
            // Get viewable
            const viewableToLoad = viewable || document.getRoot().getDefaultGeometry();
            
            if (!viewableToLoad) {
                throw new ViewerError('No viewable found in document');
            }

            this.logger.info('Loading viewable', {
                guid: viewableToLoad.guid()
            });

            // Setup progress handler if provided
            if (onProgress) {
                this.viewer.addEventListener(
                    (window as any).Autodesk.Viewing.PROGRESS_UPDATE_EVENT,
                    onProgress
                );
            }

            // Load the viewable
            const model = await withTimeout(
                this.perfLogger.measure('viewable-load', () =>
                    this.viewer.loadDocumentNode(document, viewableToLoad)
                ),
                timeout,
                `Viewable load timeout after ${timeout}ms`
            );

            this.model = model;
            
            // Store loaded model
            this.state.loadedModels.set(model.id, {
                model,
                document,
                viewable: viewableToLoad,
                loadedAt: new Date()
            });

            // Wait for geometry if requested
            if (waitForGeometry) {
                await this.waitForGeometryLoaded(timeout);
            }

            // Remove progress handler
            if (onProgress) {
                this.viewer.removeEventListener(
                    (window as any).Autodesk.Viewing.PROGRESS_UPDATE_EVENT,
                    onProgress
                );
            }

            this.logger.info('Viewable loaded successfully');
            return model;

        } catch (error) {
            this.logger.error('Failed to load viewable', error);
            throw new ViewerError('Viewable loading failed', null, { originalError: error });
        }
    }

    /**
     * Loads model directly from URN
     */
    public async loadModel(urn: string, options: LoadOptions = {}): Promise<any> {
        this.logger.info('Loading model from URN', { urn });
        
        const document = await this.loadDocument(urn, options);
        const model = await this.loadViewable(document, options);
        
        return model;
    }

    /**
     * Waits for geometry to be loaded
     * @throws {TimeoutError} If timeout exceeded
     */
    public async waitForGeometryLoaded(timeout: number = 30000): Promise<void> {
        if (!this.viewer) {
            throw new ViewerError('Viewer not created');
        }

        return new Promise((resolve, reject) => {
            const timeoutId = setTimeout(() => {
                reject(new TimeoutError('Geometry loading timeout', timeout));
            }, timeout);

            const handler = () => {
                clearTimeout(timeoutId);
                this.logger.debug('Geometry loaded');
                resolve();
            };

            this.viewer.addEventListener(
                (window as any).Autodesk.Viewing.GEOMETRY_LOADED_EVENT,
                handler,
                { once: true }
            );
        });
    }

    /**
     * Gets properties for elements
     */
    public async getProperties(dbIds: number | number[], options: { timeout?: number } = {}): Promise<PropertiesResult | PropertiesResult[]> {
        if (!this.viewer || !this.viewer.model) {
            throw new ViewerError('No model loaded');
        }

        const { timeout = 5000 } = options;
        const isArray = Array.isArray(dbIds);
        const ids = isArray ? dbIds : [dbIds];

        // Validate dbIds
        ids.forEach(id => {
            Validator.validate(id, CommonSchemas.dbId, 'dbId');
        });

        this.logger.debug('Getting properties', { dbIds: ids });

        try {
            const results = await Promise.all(
                ids.map(dbId => 
                    withTimeout(
                        new Promise<PropertiesResult>((resolve, reject) => {
                            this.viewer.getProperties(dbId, resolve, reject);
                        }),
                        timeout,
                        `Property fetch timeout for dbId ${dbId}`
                    )
                )
            );

            return isArray ? results : results[0];
        } catch (error) {
            this.logger.error('Failed to get properties', error);
            throw new ViewerError('Failed to get element properties', null, { 
                dbIds, 
                originalError: error 
            });
        }
    }

    /**
     * Gets bulk properties for multiple elements
     */
    public async getBulkProperties(dbIds: number[], propNames?: string[] | null): Promise<any[]> {
        if (!this.viewer || !this.viewer.model) {
            throw new ViewerError('No model loaded');
        }

        // Validate input
        Validator.validate(dbIds, { type: 'array', required: true }, 'dbIds');
        
        this.logger.debug('Getting bulk properties', { 
            count: dbIds.length,
            propNames 
        });

        return this.perfLogger.measure('bulk-properties', () =>
            new Promise((resolve, reject) => {
                this.viewer.model.getBulkProperties(dbIds, propNames, resolve, reject);
            })
        );
    }

    /**
     * Searches for elements by property
     */
    public async searchByProperty(propertyName: string, value: string | number, options: SearchOptions = {}): Promise<number[]> {
        if (!this.viewer || !this.viewer.model) {
            throw new ViewerError('No model loaded');
        }

        const { caseSensitive = false, exactMatch = true } = options;
        
        this.logger.debug('Searching by property', {
            propertyName,
            value,
            options
        });

        return this.perfLogger.measure('property-search', () =>
            new Promise<number[]>((resolve, reject) => {
                const foundIds: number[] = [];
                
                this.viewer.search(
                    value,
                    (dbIds: number[]) => {
                        foundIds.push(...dbIds);
                        resolve(foundIds);
                    },
                    reject,
                    [propertyName],
                    { 
                        caseSensitive,
                        exactMatch 
                    }
                );
            })
        );
    }

    /**
     * Gets instance tree
     */
    public getInstanceTree(): any {
        if (!this.viewer || !this.viewer.model) {
            throw new ViewerError('No model loaded');
        }

        return this.viewer.model.getInstanceTree();
    }

    /**
     * Gets element bounding box
     */
    public getElementBoundingBox(dbId: number): any | null {
        if (!this.viewer || !this.viewer.model) {
            throw new ViewerError('No model loaded');
        }

        Validator.validate(dbId, CommonSchemas.dbId, 'dbId');

        try {
            const instanceTree = this.viewer.model.getData().instanceTree;
            if (!instanceTree) return null;
            
            const bounds = new (window as any).THREE.Box3();
            let hasFragments = false;
            
            instanceTree.enumNodeFragments(dbId, (fragId: number) => {
                try {
                    const fragBox = new (window as any).THREE.Box3();
                    this.viewer.model.getFragmentList().getWorldBounds(fragId, fragBox);
                    
                    if (!fragBox.isEmpty() && 
                        isFinite(fragBox.min.x) && isFinite(fragBox.max.x)) {
                        bounds.union(fragBox);
                        hasFragments = true;
                    }
                } catch (error) {
                    this.logger.warn('Error getting fragment bounds', { fragId, error });
                }
            }, true);
            
            return hasFragments && !bounds.isEmpty() ? bounds : null;
            
        } catch (error) {
            this.logger.error('Error getting bounding box', { dbId, error });
            throw new ViewerError('Failed to get element bounding box', null, {
                dbId,
                originalError: error
            });
        }
    }

    /**
     * Gets all database IDs
     */
    public async getAllDbIds(): Promise<number[]> {
        if (!this.viewer || !this.viewer.model) {
            throw new ViewerError('No model loaded');
        }

        return new Promise((resolve, reject) => {
            const tree = this.viewer.model.getInstanceTree();
            if (!tree) {
                reject(new ViewerError('Instance tree not available'));
                return;
            }
            
            const allDbIds: number[] = [];
            tree.enumNodeChildren(tree.getRootId(), (dbId: number) => {
                allDbIds.push(dbId);
            }, true);
            
            this.logger.debug(`Found ${allDbIds.length} database IDs`);
            resolve(allDbIds);
        });
    }

    // ===========================
    // VIEWER OPERATIONS
    // ===========================

    /**
     * Isolates specific elements
     */
    public isolate(dbIds: number[]): void {
        if (!this.viewer) return;
        
        Validator.validate(dbIds, { type: 'array' }, 'dbIds');
        this.viewer.isolate(dbIds);
        this.logger.debug('Elements isolated', { count: dbIds.length });
    }

    /**
     * Shows all elements
     */
    public showAll(): void {
        if (!this.viewer) return;
        
        this.viewer.showAll();
        this.logger.debug('All elements shown');
    }

    /**
     * Hides elements
     */
    public hide(dbIds: number[]): void {
        if (!this.viewer) return;
        
        Validator.validate(dbIds, { type: 'array' }, 'dbIds');
        this.viewer.hide(dbIds);
        this.logger.debug('Elements hidden', { count: dbIds.length });
    }

    /**
     * Shows elements
     */
    public show(dbIds: number[]): void {
        if (!this.viewer) return;
        
        Validator.validate(dbIds, { type: 'array' }, 'dbIds');
        this.viewer.show(dbIds);
        this.logger.debug('Elements shown', { count: dbIds.length });
    }

    /**
     * Fits camera to elements
     */
    public fitToView(dbIds?: number[] | null, immediate: boolean = false): void {
        if (!this.viewer) return;

        if (dbIds) {
            Validator.validate(dbIds, { type: 'array' }, 'dbIds');
            this.viewer.fitToView(dbIds, this.viewer.model, immediate);
        } else {
            this.viewer.fitToView(undefined, undefined, immediate);
        }
        
        this.logger.debug('Fit to view', { dbIds: dbIds?.length, immediate });
    }

    /**
     * Selects elements
     */
    public select(dbIds: number[]): void {
        if (!this.viewer) return;
        
        Validator.validate(dbIds, { type: 'array' }, 'dbIds');
        this.viewer.select(dbIds);
        this.state.selection = dbIds;
        this.logger.debug('Elements selected', { count: dbIds.length });
    }

    /**
     * Clears selection
     */
    public clearSelection(): void {
        if (!this.viewer) return;
        
        this.viewer.clearSelection();
        this.state.selection = [];
        this.logger.debug('Selection cleared');
    }

    /**
     * Gets current selection
     */
    public getSelection(): number[] {
        if (!this.viewer) return [];
        return this.viewer.getSelection();
    }

    // ===========================
    // THEMING AND COLORS
    // ===========================

    /**
     * Sets theme color for elements
     */
    public setThemingColor(dbId: number, color: Color): void {
        if (!this.viewer) return;
        
        Validator.validate(dbId, CommonSchemas.dbId, 'dbId');
        
        const colorVector = new (window as any).THREE.Vector4(
            color.r || color.x || 0,
            color.g || color.y || 0,
            color.b || color.z || 0,
            color.a || color.w || 1
        );
        
        this.viewer.setThemingColor(dbId, colorVector);
        this.logger.debug('Theme color set', { dbId });
    }

    /**
     * Clears all theme colors
     */
    public clearThemingColors(): void {
        if (!this.viewer) return;
        
        this.viewer.clearThemingColors();
        this.logger.debug('Theme colors cleared');
    }

    // ===========================
    // EXTENSIONS
    // ===========================

    /**
     * Loads an extension
     */
    public async loadExtension(extensionId: string): Promise<any> {
        if (!this.viewer) {
            throw new ViewerError('Viewer not created');
        }

        Validator.validate(extensionId, { type: 'string', required: true }, 'extensionId');
        
        this.logger.info('Loading extension', { extensionId });

        try {
            const extension = await this.viewer.loadExtension(extensionId);
            this.extensions.set(extensionId, extension);
            this.logger.info('Extension loaded', { extensionId });
            return extension;
        } catch (error) {
            this.logger.error('Failed to load extension', { extensionId, error });
            throw new ViewerError(`Failed to load extension: ${extensionId}`, null, {
                extensionId,
                originalError: error
            });
        }
    }

    /**
     * Unloads an extension
     */
    public unloadExtension(extensionId: string): boolean {
        if (!this.viewer) return false;
        
        Validator.validate(extensionId, { type: 'string', required: true }, 'extensionId');
        
        const result = this.viewer.unloadExtension(extensionId);
        if (result) {
            this.extensions.delete(extensionId);
            this.logger.info('Extension unloaded', { extensionId });
        }
        
        return result;
    }

    /**
     * Gets loaded extension
     */
    public getExtension(extensionId: string): any | null {
        return this.extensions.get(extensionId) || null;
    }

    // ===========================
    // NAVIGATION AND CAMERA
    // ===========================

    /**
     * Sets active navigation tool
     */
    public setNavigationTool(toolName: string): void {
        if (!this.viewer) return;
        
        const validTools = ['orbit', 'pan', 'zoom', 'freeorbit', 'firstperson'];
        Validator.validate(toolName, { 
            type: 'string', 
            enum: validTools 
        }, 'toolName');
        
        this.viewer.setActiveNavigationTool(toolName);
        this.logger.debug('Navigation tool set', { toolName });
    }

    /**
     * Gets camera state
     */
    public getCameraState(): any | null {
        if (!this.viewer) return null;
        
        const state = this.viewer.getState();
        this.state.camera = state;
        return state;
    }

    /**
     * Restores camera state
     */
    public restoreCameraState(state: any): void {
        if (!this.viewer) return;
        
        Validator.validate(state, { type: 'object', required: true }, 'state');
        
        this.viewer.restoreState(state);
        this.state.camera = state;
        this.logger.debug('Camera state restored');
    }

    // ===========================
    // SCREENSHOTS
    // ===========================

    /**
     * Takes screenshot
     */
    public getScreenshot(options: ScreenshotOptions = {}): string | null {
        if (!this.viewer) return null;
        
        const { width, height, format = 'png' } = options;
        
        const screenshot = this.viewer.getScreenShot(width, height);
        this.logger.debug('Screenshot taken', { width, height, format });
        
        return screenshot;
    }

    // ===========================
    // EVENT MANAGEMENT
    // ===========================

    /**
     * Adds event listener
     */
    public addEventListener(eventName: string, callback: Function, options: any = {}): void {
        if (!this.viewer) return;
        
        Validator.validate(eventName, { type: 'string', required: true }, 'eventName');
        Validator.validate(callback, { type: 'function', required: true }, 'callback');
        
        // Store handler reference
        if (!this.eventHandlers.has(eventName)) {
            this.eventHandlers.set(eventName, new Set());
        }
        this.eventHandlers.get(eventName)!.add(callback);
        
        this.viewer.addEventListener(eventName, callback, options);
        this.logger.debug('Event listener added', { eventName });
    }

    /**
     * Removes event listener
     */
    public removeEventListener(eventName: string, callback: Function): void {
        if (!this.viewer) return;
        
        this.viewer.removeEventListener(eventName, callback);
        
        // Remove from stored handlers
        if (this.eventHandlers.has(eventName)) {
            this.eventHandlers.get(eventName)!.delete(callback);
        }
        
        this.logger.debug('Event listener removed', { eventName });
    }

    /**
     * Sets up default event handlers
     * @private
     */
    private _setupDefaultEventHandlers(): void {
        // Selection changed
        this.addEventListener(ViewerEvents.SELECTION_CHANGED, (event: any) => {
            this.state.selection = event.dbIdArray || [];
            this.logger.debug('Selection changed', { count: this.state.selection.length });
        });

        // Geometry loaded
        this.addEventListener(ViewerEvents.GEOMETRY_LOADED, () => {
            this.logger.info('Geometry loaded event');
        });

        // Error handler
        this.addEventListener(ViewerEvents.ERROR, (error: any) => {
            this.logger.error('Viewer error event', error);
        });
    }

    // ===========================
    // CLEANUP
    // ===========================

    /**
     * Checks if viewer is initialized
     */
    public isInitialized(): boolean {
        return this.initialized;
    }

    /**
     * Destroys viewer and cleans up resources
     */
    public destroy(): void {
        this.logger.info('Destroying viewer');
        
        // Remove all event listeners
        this.eventHandlers.forEach((handlers, eventName) => {
            handlers.forEach(handler => {
                this.removeEventListener(eventName, handler);
            });
        });
        this.eventHandlers.clear();
        
        // Unload extensions
        this.extensions.forEach((extension, id) => {
            this.unloadExtension(id);
        });
        this.extensions.clear();
        
        // Destroy viewer
        if (this.viewer) {
            this.viewer.finish();
            this.viewer = null;
        }
        
        // Clear state
        this.document = null;
        this.model = null;
        this.viewerContainer = null;
        this.initialized = false;
        this.state = {
            isLoading: false,
            currentUrn: null,
            loadedModels: new Map(),
            selection: [],
            camera: null
        };
        
        this.logger.info('Viewer destroyed');
    }
}

// Create singleton instance
export const viewerClient = new ViewerClient();

// Export default
export default ViewerClient;