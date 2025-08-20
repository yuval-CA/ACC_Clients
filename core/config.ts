/**
 * Configuration Management for APS/ACC API Client
 * Centralizes all configuration settings and environment variables
 * @module core/config
 */

import { ConfigurationError } from './errors.js';

/**
 * Environment types
 */
export enum Environment {
    PRODUCTION = 'production',
    STAGING = 'staging',
    DEVELOPMENT = 'development',
    TEST = 'test'
}

/**
 * API endpoints configuration
 */
export interface APIEndpoints {
    base: string;
    auth: string;
    modelDerivative: string;
    dataManagement: string;
    viewer: string;
}

/**
 * Authentication configuration
 */
export interface AuthConfig {
    clientId: string | null;
    clientSecret: string | null;
    scope: string;
    tokenExpiry: number;
    refreshBuffer: number;
}

/**
 * Request configuration
 */
export interface RequestConfig {
    timeout: number;
    retryAttempts: number;
    retryDelay: number;
    maxRetryDelay: number;
    rateLimitDelay: number;
    userAgent: string;
}

/**
 * Viewer configuration
 */
export interface ViewerConfig {
    env: string;
    api: string;
    language: string;
    extensions: string[];
    theme: string;
    startOnInitialize: boolean;
}

/**
 * Cache configuration
 */
export interface CacheConfig {
    enabled: boolean;
    defaultTTL: number;
    maxSize: number;
    cleanupInterval: number;
}

/**
 * Logging configuration
 */
export interface LoggingConfig {
    enabled: boolean;
    level: string;
    includeTimestamp: boolean;
    includeStackTrace: boolean;
}

/**
 * Model derivative configuration
 */
export interface ModelDerivativeConfig {
    defaultFormat: string;
    defaultViews: string[];
    translationTimeout: number;
    translationCheckInterval: number;
}

/**
 * Data management configuration
 */
export interface DataManagementConfig {
    pageSize: number;
    maxPageSize: number;
    uploadChunkSize: number;
    downloadTimeout: number;
}

/**
 * BIM 360 configuration
 */
export interface BIM360Config {
    issuesPageSize: number;
    rfisPageSize: number;
    usersPageSize: number;
}

/**
 * Proximity analysis configuration
 */
export interface ProximityAnalysisConfig {
    searchRadius: number;
    maxResults: number;
    tolerance: number;
}

/**
 * Export configuration
 */
export interface ExportConfig {
    defaultFormat: string;
    csvDelimiter: string;
    includeTimestamp: boolean;
    compressionEnabled: boolean;
}

/**
 * Feature flags configuration
 */
export interface FeatureFlags {
    enableCaching: boolean;
    enableRetry: boolean;
    enableRateLimiting: boolean;
    enablePerformanceTracking: boolean;
    enableDetailedLogging: boolean;
}

/**
 * Complete configuration interface
 */
export interface ConfigurationData {
    environment: Environment;
    endpoints: APIEndpoints;
    auth: AuthConfig;
    request: RequestConfig;
    viewer: ViewerConfig;
    cache: CacheConfig;
    logging: LoggingConfig;
    modelDerivative: ModelDerivativeConfig;
    dataManagement: DataManagementConfig;
    bim360: BIM360Config;
    proximityAnalysis: ProximityAnalysisConfig;
    export: ExportConfig;
    features: FeatureFlags;
}

/**
 * Configuration class for managing application settings
 */
export class Configuration {
    private _config: ConfigurationData;
    private _locked: boolean = false;

    constructor() {
        // Default configuration
        this._config = {
            environment: Environment.PRODUCTION,
            
            // API Endpoints
            endpoints: {
                base: 'https://developer.api.autodesk.com',
                auth: 'https://developer.api.autodesk.com/authentication/v2',
                modelDerivative: 'https://developer.api.autodesk.com/modelderivative/v2',
                dataManagement: 'https://developer.api.autodesk.com',
                viewer: 'https://developer.api.autodesk.com/derivativeservice/v2'
            },

            // Authentication
            auth: {
                clientId: null,
                clientSecret: null,
                scope: 'data:read data:write data:create bucket:create bucket:read',
                tokenExpiry: 3600,
                refreshBuffer: 300 // Refresh token 5 minutes before expiry
            },

            // Request settings
            request: {
                timeout: 30000, // 30 seconds
                retryAttempts: 3,
                retryDelay: 1000, // Base delay for exponential backoff
                maxRetryDelay: 30000,
                rateLimitDelay: 1000,
                userAgent: 'APS-ACC-Client/1.0.0'
            },

            // Viewer settings
            viewer: {
                env: 'AutodeskProduction',
                api: 'derivativeV2',
                language: 'en',
                extensions: [
                    'Autodesk.Viewing.MarkupsCore',
                    'Autodesk.Viewing.MarkupsGui'
                ],
                theme: 'light',
                startOnInitialize: true
            },

            // Cache settings
            cache: {
                enabled: true,
                defaultTTL: 300000, // 5 minutes
                maxSize: 1000,
                cleanupInterval: 60000 // 1 minute
            },

            // Logging settings
            logging: {
                enabled: true,
                level: 'info',
                includeTimestamp: true,
                includeStackTrace: false
            },

            // Model derivative settings
            modelDerivative: {
                defaultFormat: 'svf2',
                defaultViews: ['2d', '3d'],
                translationTimeout: 300000, // 5 minutes
                translationCheckInterval: 2000
            },

            // Data management settings
            dataManagement: {
                pageSize: 100,
                maxPageSize: 200,
                uploadChunkSize: 5242880, // 5MB
                downloadTimeout: 60000
            },

            // BIM 360 settings
            bim360: {
                issuesPageSize: 100,
                rfisPageSize: 50,
                usersPageSize: 200
            },

            // Proximity analysis settings
            proximityAnalysis: {
                searchRadius: 100,
                maxResults: 1000,
                tolerance: 0.01
            },

            // Export settings
            export: {
                defaultFormat: 'json',
                csvDelimiter: ',',
                includeTimestamp: true,
                compressionEnabled: false
            },

            // Feature flags
            features: {
                enableCaching: true,
                enableRetry: true,
                enableRateLimiting: true,
                enablePerformanceTracking: true,
                enableDetailedLogging: false
            }
        };
    }

    /**
     * Gets configuration value by path
     */
    public get<T = unknown>(path: string, defaultValue?: T): T {
        const keys = path.split('.');
        let value: unknown = this._config;

        for (const key of keys) {
            if (value && typeof value === 'object' && key in value) {
                value = (value as Record<string, unknown>)[key];
            } else {
                return defaultValue as T;
            }
        }

        return value as T;
    }

    /**
     * Sets configuration value by path
     */
    public set(path: string, value: unknown): void {
        if (this._locked) {
            throw new ConfigurationError('Configuration is locked and cannot be modified');
        }

        const keys = path.split('.');
        const lastKey = keys.pop();
        if (!lastKey) return;

        let target: Record<string, unknown> = this._config as unknown as Record<string, unknown>;

        for (const key of keys) {
            if (!(key in target) || typeof target[key] !== 'object') {
                target[key] = {};
            }
            target = target[key] as Record<string, unknown>;
        }

        target[lastKey] = value;
    }

    /**
     * Merges configuration object
     */
    public merge(config: Partial<ConfigurationData>): void {
        if (this._locked) {
            throw new ConfigurationError('Configuration is locked and cannot be modified');
        }

        this._config = this._deepMerge(this._config, config) as ConfigurationData;
    }

    /**
     * Deep merges objects
     */
    private _deepMerge(target: unknown, source: unknown): unknown {
        if (!this._isObject(target) || !this._isObject(source)) {
            return source;
        }

        const output = { ...target } as Record<string, unknown>;
        
        Object.keys(source).forEach(key => {
            const sourceValue = (source as Record<string, unknown>)[key];
            if (this._isObject(sourceValue)) {
                if (!(key in output)) {
                    output[key] = sourceValue;
                } else {
                    output[key] = this._deepMerge(output[key], sourceValue);
                }
            } else {
                output[key] = sourceValue;
            }
        });
        
        return output;
    }

    /**
     * Checks if value is an object
     */
    private _isObject(item: unknown): item is Record<string, unknown> {
        return item !== null && typeof item === 'object' && !Array.isArray(item);
    }

    /**
     * Validates configuration
     */
    public validate(): void {
        // Validate required fields
        const required = [
            'environment',
            'endpoints.base',
            'endpoints.auth',
            'request.timeout',
            'request.retryAttempts'
        ];

        for (const path of required) {
            if (this.get(path) === undefined) {
                throw new ConfigurationError(`Required configuration missing: ${path}`);
            }
        }

        // Validate environment
        if (!Object.values(Environment).includes(this.get<Environment>('environment'))) {
            throw new ConfigurationError(`Invalid environment: ${this.get('environment')}`);
        }

        // Validate numeric values
        const numeric = [
            'request.timeout',
            'request.retryAttempts',
            'request.retryDelay',
            'cache.defaultTTL',
            'cache.maxSize'
        ];

        for (const path of numeric) {
            const value = this.get<number>(path);
            if (value !== undefined && (typeof value !== 'number' || value < 0)) {
                throw new ConfigurationError(`Invalid numeric value for ${path}: ${value}`);
            }
        }

        // Validate URLs
        const urls = [
            'endpoints.base',
            'endpoints.auth',
            'endpoints.modelDerivative',
            'endpoints.dataManagement'
        ];

        for (const path of urls) {
            const url = this.get<string>(path);
            if (url && !this._isValidUrl(url)) {
                throw new ConfigurationError(`Invalid URL for ${path}: ${url}`);
            }
        }
    }

    /**
     * Validates URL format
     */
    private _isValidUrl(url: string): boolean {
        try {
            new URL(url);
            return true;
        } catch {
            return false;
        }
    }

    /**
     * Locks configuration to prevent modifications
     */
    public lock(): void {
        this._locked = true;
    }

    /**
     * Unlocks configuration to allow modifications
     */
    public unlock(): void {
        this._locked = false;
    }

    /**
     * Checks if configuration is locked
     */
    public isLocked(): boolean {
        return this._locked;
    }

    /**
     * Gets full configuration object (read-only)
     */
    public getAll(): ConfigurationData {
        return JSON.parse(JSON.stringify(this._config)) as ConfigurationData;
    }

    /**
     * Resets configuration to defaults
     */
    public reset(): void {
        if (this._locked) {
            throw new ConfigurationError('Configuration is locked and cannot be reset');
        }
        
        const newConfig = new Configuration();
        this._config = newConfig._config;
    }

    /**
     * Loads configuration from environment variables
     */
    public loadFromEnv(env: Record<string, string | undefined> = process.env): void {
        if (this._locked) {
            throw new ConfigurationError('Configuration is locked and cannot be modified');
        }

        const envMappings: Record<string, string> = {
            'APS_ENVIRONMENT': 'environment',
            'APS_CLIENT_ID': 'auth.clientId',
            'APS_CLIENT_SECRET': 'auth.clientSecret',
            'APS_AUTH_SCOPE': 'auth.scope',
            'APS_BASE_URL': 'endpoints.base',
            'APS_REQUEST_TIMEOUT': 'request.timeout',
            'APS_RETRY_ATTEMPTS': 'request.retryAttempts',
            'APS_LOG_LEVEL': 'logging.level',
            'APS_LOG_ENABLED': 'logging.enabled',
            'APS_CACHE_ENABLED': 'cache.enabled',
            'APS_CACHE_TTL': 'cache.defaultTTL'
        };

        for (const [envKey, configPath] of Object.entries(envMappings)) {
            if (env[envKey] !== undefined) {
                let value: string | number | boolean = env[envKey] as string;
                
                // Convert string booleans
                if (value === 'true') value = true;
                if (value === 'false') value = false;
                
                // Convert string numbers
                if (typeof value === 'string' && /^\d+$/.test(value)) {
                    value = parseInt(value, 10);
                }
                
                this.set(configPath, value);
            }
        }
    }

    /**
     * Exports configuration as JSON string
     */
    public toJSON(pretty: boolean = true): string {
        return JSON.stringify(this._config, null, pretty ? 2 : 0);
    }

    /**
     * Creates configuration for specific environment
     */
    public static forEnvironment(environment: Environment): Configuration {
        const config = new Configuration();
        
        const envConfigs: Record<Environment, Partial<ConfigurationData>> = {
            [Environment.PRODUCTION]: {
                environment: Environment.PRODUCTION,
                logging: { 
                    enabled: true,
                    level: 'error', 
                    includeStackTrace: false,
                    includeTimestamp: true
                },
                features: { 
                    enableDetailedLogging: false,
                    enableCaching: true,
                    enableRetry: true,
                    enableRateLimiting: true,
                    enablePerformanceTracking: true
                }
            },
            [Environment.STAGING]: {
                environment: Environment.STAGING,
                endpoints: { 
                    base: 'https://staging-api.autodesk.com',
                    auth: 'https://staging-api.autodesk.com/authentication/v1',
                    modelDerivative: 'https://staging-api.autodesk.com/modelderivative/v2',
                    dataManagement: 'https://staging-api.autodesk.com',
                    viewer: 'https://staging-api.autodesk.com/derivativeservice/v2'
                },
                logging: { 
                    enabled: true,
                    level: 'info',
                    includeTimestamp: true,
                    includeStackTrace: false
                }
            },
            [Environment.DEVELOPMENT]: {
                environment: Environment.DEVELOPMENT,
                endpoints: { 
                    base: 'http://localhost:3000',
                    auth: 'http://localhost:3000/authentication/v1',
                    modelDerivative: 'http://localhost:3000/modelderivative/v2',
                    dataManagement: 'http://localhost:3000',
                    viewer: 'http://localhost:3000/derivativeservice/v2'
                },
                logging: { 
                    enabled: true,
                    level: 'debug', 
                    includeStackTrace: true,
                    includeTimestamp: true
                },
                features: { 
                    enableDetailedLogging: true,
                    enableCaching: true,
                    enableRetry: true,
                    enableRateLimiting: false,
                    enablePerformanceTracking: true
                }
            },
            [Environment.TEST]: {
                environment: Environment.TEST,
                endpoints: { 
                    base: 'http://localhost:3000',
                    auth: 'http://localhost:3000/authentication/v1',
                    modelDerivative: 'http://localhost:3000/modelderivative/v2',
                    dataManagement: 'http://localhost:3000',
                    viewer: 'http://localhost:3000/derivativeservice/v2'
                },
                logging: { 
                    enabled: false,
                    level: 'error',
                    includeTimestamp: false,
                    includeStackTrace: false
                },
                cache: { 
                    enabled: false,
                    defaultTTL: 0,
                    maxSize: 0,
                    cleanupInterval: 0
                }
            }
        };

        if (envConfigs[environment]) {
            config.merge(envConfigs[environment]);
        }

        return config;
    }
}

/**
 * Global configuration instance
 */
export const config = new Configuration();

// Default export
export default Configuration;