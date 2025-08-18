/**
 * Data Management Client for Autodesk Platform Services
 * Enhanced with chunked uploads, retry logic, and progress tracking
 * @module clients/data-management-client
 */

import { HTTPClient } from '../core/http-client.js';
import { ValidationError, NotFoundError, NetworkError } from '../core/errors.js';
import { createLogger, PerformanceLogger } from '../core/logger.js';
import { config } from '../core/config.js';
import { Validator, CommonSchemas } from '../core/validators.js';
import { chunkArray, formatFileSize, getFileExtension } from '../utils/index.js';

/**
 * Hub types enumeration
 */
export enum HubType {
    BIM360 = 'bim360',
    ACC = 'autodesk_construction_cloud',
    FUSION = 'fusion_team',
    PERSONAL = 'personal'
}

/**
 * Item types enumeration
 */
export enum ItemType {
    FILE = 'items:autodesk.core:File',
    FOLDER = 'folders:autodesk.core:Folder',
    PROJECT = 'projects:autodesk.core:Project'
}

/**
 * Query options interface
 */
export interface QueryOptions {
    pageLimit?: number;
    pageOffset?: string;
    includeRels?: string[];
    filterType?: string[];
    filterExtensionType?: string[];
    filterName?: string;
    useCache?: boolean;
    forceRefresh?: boolean;
}

/**
 * Upload progress interface
 */
export interface UploadProgress {
    loaded: number;
    total: number;
    progress: number;
    chunk?: number;
    totalChunks?: number;
}

/**
 * Upload options interface
 */
export interface UploadOptions {
    chunkSize?: number;
    onProgress?: (progress: UploadProgress) => void;
    metadata?: Record<string, any>;
    resumable?: boolean;
}

/**
 * Download options interface
 */
export interface DownloadOptions {
    onProgress?: (progress: { loaded: number; total: number; progress: number }) => void;
    timeout?: number;
}

/**
 * Active upload tracking interface
 */
interface ActiveUpload {
    fileName: string;
    fileSize: number;
    uploaded: number;
    startTime: number;
}

/**
 * Hub data interface
 */
export interface HubData {
    id: string;
    type: string;
    attributes: {
        name: string;
        extension?: {
            type: string;
            version: string;
        };
    };
    relationships?: Record<string, any>;
}

/**
 * Project data interface
 */
export interface ProjectData {
    id: string;
    type: string;
    attributes: {
        name: string;
        extension?: {
            type: string;
            version: string;
        };
    };
    relationships?: Record<string, any>;
}

/**
 * Folder data interface
 */
export interface FolderData {
    id: string;
    type: string;
    attributes: {
        name: string;
        displayName?: string;
        extension?: {
            type: string;
            version: string;
        };
    };
    relationships?: Record<string, any>;
}

/**
 * Item data interface
 */
export interface ItemData {
    id: string;
    type: string;
    attributes: {
        displayName: string;
        name?: string;
        extension?: {
            type: string;
            version: string;
        };
    };
    relationships?: Record<string, any>;
}

/**
 * Version data interface
 */
export interface VersionData {
    id: string;
    type: string;
    attributes: {
        name: string;
        displayName?: string;
        extension?: {
            type: string;
            version: string;
        };
    };
    relationships?: Record<string, any>;
}

/**
 * Storage data interface
 */
export interface StorageData {
    id: string;
    type: string;
    attributes?: Record<string, any>;
    relationships?: {
        target?: {
            meta?: {
                link?: {
                    href: string;
                };
            };
        };
    };
}

/**
 * Enhanced Data Management Client
 */
export class DataManagementClient {
    private readonly logger: ReturnType<typeof createLogger>;
    private readonly perfLogger: PerformanceLogger;
    private readonly httpClient: HTTPClient;
    private readonly activeUploads: Map<string, ActiveUpload>;
    private hubsCache: HubData[] | null = null;
    private hubsCacheTime: number = 0;
    private readonly hubsCacheTTL: number = 300000; // 5 minutes

    /**
     * Creates a DataManagementClient instance
     */
    constructor(httpClient?: HTTPClient | null, logger?: ReturnType<typeof createLogger> | null) {
        this.logger = logger || createLogger('DataManagementClient');
        this.perfLogger = new PerformanceLogger(this.logger);
        
        this.httpClient = httpClient || new HTTPClient({
            baseURL: config.get('endpoints.dataManagement'),
            authProvider: null // Will be set by main client
        });
        
        // Upload tracking
        this.activeUploads = new Map();
    }
    
    // ===========================
    // HUBS AND PROJECTS
    // ===========================
    
    /**
     * Gets all accessible hubs
     */
    public async getHubs(options: QueryOptions = {}): Promise<HubData[]> {
        const { useCache = true, forceRefresh = false } = options;
        
        // Check cache
        if (useCache && !forceRefresh && this.hubsCache && 
            (Date.now() - this.hubsCacheTime) < this.hubsCacheTTL) {
            this.logger.debug('Returning cached hubs');
            return this.hubsCache;
        }
        
        this.logger.info('Getting hubs');
        
        try {
            const response = await this.perfLogger.measure('get-hubs', () =>
                this.httpClient.get('/project/v1/hubs')
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get hubs: ${response.statusText}`,
                    response.status
                );
            }
            
            const hubs = response.data.data as HubData[] || [];
            
            // Cache results
            if (useCache) {
                this.hubsCache = hubs;
                this.hubsCacheTime = Date.now();
            }
            
            this.logger.info(`Found ${hubs.length} hubs`);
            
            return hubs;
            
        } catch (error) {
            this.logger.error('Failed to get hubs', error);
            throw error;
        }
    }
    
    /**
     * Gets projects within a hub
     */
    public async getProjects(hubId: string, options: QueryOptions = {}): Promise<ProjectData[]> {
        Validator.validate(hubId, CommonSchemas.hubId, 'hubId');
        
        const {
            pageLimit = config.get('dataManagement.pageSize', 100),
            pageOffset,
            includeRels = []
        } = options;
        
        this.logger.info('Getting projects', { hubId, pageLimit });
        
        try {
            const params: Record<string, any> = {
                'page[limit]': pageLimit
            };
            
            if (pageOffset) {
                params['page[offset]'] = pageOffset;
            }
            
            if (includeRels.length > 0) {
                params.include = includeRels.join(',');
            }
            
            const response = await this.httpClient.get(
                `/project/v1/hubs/${hubId}/projects`,
                { params }
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get projects: ${response.statusText}`,
                    response.status
                );
            }
            
            const projects = response.data.data as ProjectData[] || [];
            
            this.logger.info(`Found ${projects.length} projects in hub`, { hubId });
            
            return projects;
            
        } catch (error) {
            this.logger.error('Failed to get projects', { hubId, error });
            throw error;
        }
    }
    
    /**
     * Gets project details
     */
    public async getProject(hubId: string, projectId: string): Promise<ProjectData> {
        Validator.validate(hubId, CommonSchemas.hubId, 'hubId');
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        
        this.logger.debug('Getting project details', { hubId, projectId });
        
        try {
            const response = await this.httpClient.get(
                `/project/v1/hubs/${hubId}/projects/${projectId}`
            );
            
            if (response.status === 404) {
                throw new NotFoundError(
                    'Project not found',
                    'project',
                    projectId
                );
            }
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get project: ${response.statusText}`,
                    response.status
                );
            }
            
            return response.data.data as ProjectData;
            
        } catch (error) {
            this.logger.error('Failed to get project', { hubId, projectId, error });
            throw error;
        }
    }
    
    // ===========================
    // FOLDERS AND CONTENTS
    // ===========================
    
    /**
     * Gets top-level folders in a project
     */
    public async getProjectTopFolders(hubId: string, projectId: string): Promise<FolderData[]> {
        Validator.validate(hubId, CommonSchemas.hubId, 'hubId');
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        
        this.logger.info('Getting top folders', { hubId, projectId });
        
        try {
            const response = await this.httpClient.get(
                `/project/v1/hubs/${hubId}/projects/${projectId}/topFolders`
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get top folders: ${response.statusText}`,
                    response.status
                );
            }
            
            const folders = response.data.data as FolderData[] || [];
            
            this.logger.info(`Found ${folders.length} top folders`, { projectId });
            
            return folders;
            
        } catch (error) {
            this.logger.error('Failed to get top folders', { projectId, error });
            throw error;
        }
    }
    
    /**
     * Gets folder contents
     */
    public async getFolderContents(
        projectId: string, 
        folderId: string, 
        options: QueryOptions = {}
    ): Promise<(FolderData | ItemData)[]> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        Validator.validate(folderId, { type: 'string', required: true }, 'folderId');
        
        const {
            pageLimit = config.get('dataManagement.pageSize', 100),
            pageOffset,
            includeRels = [],
            filterType = [],
            filterExtensionType = [],
            filterName
        } = options;
        
        this.logger.info('Getting folder contents', {
            projectId,
            folderId,
            filters: { filterType, filterExtensionType, filterName }
        });
        
        try {
            const params: Record<string, any> = {
                'page[limit]': pageLimit
            };
            
            if (pageOffset) params['page[offset]'] = pageOffset;
            if (includeRels.length > 0) params.include = includeRels.join(',');
            if (filterName) params['filter[name]'] = filterName;
            
            // Add multiple filter values
            filterType.forEach(type => {
                params['filter[type]'] = type;
            });
            
            filterExtensionType.forEach(ext => {
                params['filter[extension.type]'] = ext;
            });
            
            const response = await this.perfLogger.measure('get-folder-contents', () =>
                this.httpClient.get(
                    `/data/v1/projects/${projectId}/folders/${folderId}/contents`,
                    { params }
                )
            );
            
            if (response.status === 404) {
                throw new NotFoundError(
                    'Folder not found',
                    'folder',
                    folderId
                );
            }
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get folder contents: ${response.statusText}`,
                    response.status
                );
            }
            
            const contents = response.data.data as (FolderData | ItemData)[] || [];
            
            this.logger.info(`Found ${contents.length} items in folder`, {
                folderId,
                types: [...new Set(contents.map(c => c.type))]
            });
            
            return contents;
            
        } catch (error) {
            this.logger.error('Failed to get folder contents', {
                projectId,
                folderId,
                error
            });
            throw error;
        }
    }
    
    /**
     * Creates a folder
     */
    public async createFolder(
        projectId: string, 
        parentFolderId: string, 
        folderName: string
    ): Promise<FolderData> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        Validator.validate(parentFolderId, { type: 'string', required: true }, 'parentFolderId');
        Validator.validate(folderName, { 
            type: 'string', 
            required: true,
            min: 1,
            max: 255
        }, 'folderName');
        
        this.logger.info('Creating folder', {
            projectId,
            parentFolderId,
            folderName
        });
        
        const payload = {
            data: {
                type: 'folders',
                attributes: {
                    name: folderName,
                    extension: {
                        type: 'folders:autodesk.core:Folder',
                        version: '1.0'
                    }
                },
                relationships: {
                    parent: {
                        data: {
                            type: 'folders',
                            id: parentFolderId
                        }
                    }
                }
            }
        };
        
        try {
            const response = await this.httpClient.post(
                `/data/v1/projects/${projectId}/folders`,
                payload,
                {
                    headers: {
                        'Content-Type': 'application/vnd.api+json'
                    }
                }
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to create folder: ${response.statusText}`,
                    response.status
                );
            }
            
            this.logger.info('Folder created', {
                folderName,
                folderId: response.data.data.id
            });
            
            return response.data.data as FolderData;
            
        } catch (error) {
            this.logger.error('Failed to create folder', {
                projectId,
                folderName,
                error
            });
            throw error;
        }
    }
    
    // ===========================
    // ITEMS AND VERSIONS
    // ===========================
    
    /**
     * Gets item details
     */
    public async getItem(
        projectId: string, 
        itemId: string, 
        options: { includeRels?: string[] } = {}
    ): Promise<ItemData> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        Validator.validate(itemId, { type: 'string', required: true }, 'itemId');
        
        const { includeRels = [] } = options;
        
        this.logger.debug('Getting item', { projectId, itemId });
        
        try {
            const params: Record<string, any> = {};
            if (includeRels.length > 0) {
                params.include = includeRels.join(',');
            }
            
            const response = await this.httpClient.get(
                `/data/v1/projects/${projectId}/items/${itemId}`,
                { params }
            );
            
            if (response.status === 404) {
                throw new NotFoundError(
                    'Item not found',
                    'item',
                    itemId
                );
            }
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get item: ${response.statusText}`,
                    response.status
                );
            }
            
            return response.data.data as ItemData;
            
        } catch (error) {
            this.logger.error('Failed to get item', { projectId, itemId, error });
            throw error;
        }
    }
    
    /**
     * Gets versions of an item
     */
    public async getItemVersions(
        projectId: string, 
        itemId: string, 
        options: QueryOptions = {}
    ): Promise<VersionData[]> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        Validator.validate(itemId, { type: 'string', required: true }, 'itemId');
        
        const {
            pageLimit = config.get('dataManagement.pageSize', 100),
            pageOffset
        } = options;
        
        this.logger.info('Getting item versions', { projectId, itemId });
        
        try {
            const params: Record<string, any> = {
                'page[limit]': pageLimit
            };
            
            if (pageOffset) {
                params['page[offset]'] = pageOffset;
            }
            
            const response = await this.httpClient.get(
                `/data/v1/projects/${projectId}/items/${itemId}/versions`,
                { params }
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to get item versions: ${response.statusText}`,
                    response.status
                );
            }
            
            const versions = response.data.data as VersionData[] || [];
            
            this.logger.info(`Found ${versions.length} versions`, { itemId });
            
            return versions;
            
        } catch (error) {
            this.logger.error('Failed to get item versions', {
                projectId,
                itemId,
                error
            });
            throw error;
        }
    }
    
    // ===========================
    // FILE UPLOAD
    // ===========================
    
    /**
     * Creates storage location for upload
     */
    public async createStorage(
        projectId: string, 
        folderId: string, 
        fileName: string
    ): Promise<StorageData> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        Validator.validate(folderId, { type: 'string', required: true }, 'folderId');
        Validator.validate(fileName, { 
            type: 'string', 
            required: true,
            min: 1
        }, 'fileName');
        
        this.logger.info('Creating storage location', {
            projectId,
            folderId,
            fileName
        });
        
        const payload = {
            data: {
                type: 'objects',
                attributes: {
                    name: fileName
                },
                relationships: {
                    target: {
                        data: {
                            type: 'folders',
                            id: folderId
                        }
                    }
                }
            }
        };
        
        try {
            const response = await this.httpClient.post(
                `/data/v1/projects/${projectId}/storage`,
                payload,
                {
                    headers: {
                        'Content-Type': 'application/vnd.api+json'
                    }
                }
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to create storage: ${response.statusText}`,
                    response.status
                );
            }
            
            const storageData = response.data.data as StorageData;
            
            this.logger.info('Storage location created', {
                fileName,
                objectId: storageData.id,
                uploadUrl: storageData.relationships?.target?.meta?.link?.href
            });
            
            return storageData;
            
        } catch (error) {
            this.logger.error('Failed to create storage', {
                projectId,
                fileName,
                error
            });
            throw error;
        }
    }
    
    /**
     * Uploads a file
     */
    public async uploadFile(
        uploadUrl: string, 
        file: File | Blob | ArrayBuffer, 
        options: UploadOptions = {}
    ): Promise<any> {
        Validator.validate(uploadUrl, { type: 'url', required: true }, 'uploadUrl');
        
        const {
            chunkSize = config.get('dataManagement.uploadChunkSize', 5242880), // 5MB
            onProgress = null,
            resumable = true
        } = options;
        
        const fileSize = (file as any).size || (file as any).byteLength || (file as ArrayBuffer).byteLength;
        const fileName = (file as File).name || 'upload';
        
        this.logger.info('Starting file upload', {
            fileName,
            fileSize: formatFileSize(fileSize),
            chunked: fileSize > chunkSize
        });
        
        // Track upload
        const uploadId = `${Date.now()}_${fileName}`;
        this.activeUploads.set(uploadId, {
            fileName,
            fileSize,
            uploaded: 0,
            startTime: Date.now()
        });
        
        try {
            let response;
            
            if (fileSize > chunkSize && resumable) {
                // Chunked upload for large files
                response = await this._uploadChunked(
                    uploadUrl,
                    file,
                    chunkSize,
                    onProgress,
                    uploadId
                );
            } else {
                // Simple upload for small files
                response = await this._uploadSimple(
                    uploadUrl,
                    file,
                    onProgress,
                    uploadId
                );
            }
            
            this.logger.info('File uploaded successfully', {
                fileName,
                duration: Date.now() - this.activeUploads.get(uploadId)!.startTime
            });
            
            // Clean up tracking
            this.activeUploads.delete(uploadId);
            
            return response;
            
        } catch (error) {
            this.logger.error('File upload failed', {
                fileName,
                error
            });
            
            // Clean up tracking
            this.activeUploads.delete(uploadId);
            
            throw error;
        }
    }
    
    /**
     * Simple file upload
     * @private
     */
    private async _uploadSimple(
        uploadUrl: string, 
        file: File | Blob | ArrayBuffer, 
        onProgress: ((progress: UploadProgress) => void) | null, 
        uploadId: string
    ): Promise<any> {
        return this.perfLogger.measure('simple-upload', () =>
            new Promise((resolve, reject) => {
                const xhr = new XMLHttpRequest();
                
                // Progress tracking
                if (onProgress) {
                    xhr.upload.addEventListener('progress', (event) => {
                        if (event.lengthComputable) {
                            const progress = (event.loaded / event.total) * 100;
                            
                            // Update tracking
                            const upload = this.activeUploads.get(uploadId);
                            if (upload) {
                                upload.uploaded = event.loaded;
                            }
                            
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
            })
        );
    }
    
    /**
     * Chunked file upload
     * @private
     */
    private async _uploadChunked(
        uploadUrl: string, 
        file: File | Blob | ArrayBuffer, 
        chunkSize: number, 
        onProgress: ((progress: UploadProgress) => void) | null, 
        uploadId: string
    ): Promise<any> {
        const fileSize = (file as any).size || (file as any).byteLength || (file as ArrayBuffer).byteLength;
        const totalChunks = Math.ceil(fileSize / chunkSize);
        let uploadedBytes = 0;
        
        this.logger.info(`Starting chunked upload`, {
            totalChunks,
            chunkSize: formatFileSize(chunkSize)
        });
        
        for (let i = 0; i < totalChunks; i++) {
            const start = i * chunkSize;
            const end = Math.min(start + chunkSize, fileSize);
            const chunk = (file as Blob).slice ? 
                (file as Blob).slice(start, end) : 
                (file as ArrayBuffer).slice(start, end);
            
            this.logger.debug(`Uploading chunk ${i + 1}/${totalChunks}`, {
                start,
                end,
                size: end - start
            });
            
            // Upload chunk with range header
            const response = await this.httpClient.put(uploadUrl, chunk, {
                headers: {
                    'Content-Range': `bytes ${start}-${end - 1}/${fileSize}`,
                    'Content-Type': 'application/octet-stream'
                },
                retryAttempts: 3
            });
            
            if (!response.isSuccess() && response.status !== 308) {
                throw new NetworkError(
                    `Chunk upload failed: ${response.statusText}`,
                    response.status
                );
            }
            
            uploadedBytes = end;
            
            // Update tracking
            const upload = this.activeUploads.get(uploadId);
            if (upload) {
                upload.uploaded = uploadedBytes;
            }
            
            // Report progress
            if (onProgress) {
                onProgress({
                    loaded: uploadedBytes,
                    total: fileSize,
                    progress: (uploadedBytes / fileSize) * 100,
                    chunk: i + 1,
                    totalChunks
                });
            }
        }
        
        return { status: 200, data: { success: true } };
    }
    
    /**
     * Creates first version of an item
     */
    public async createItem(
        projectId: string, 
        folderId: string, 
        objectId: string, 
        fileName: string
    ): Promise<ItemData> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        Validator.validate(folderId, { type: 'string', required: true }, 'folderId');
        Validator.validate(objectId, { type: 'string', required: true }, 'objectId');
        Validator.validate(fileName, { type: 'string', required: true }, 'fileName');
        
        this.logger.info('Creating item', {
            projectId,
            folderId,
            fileName
        });
        
        const payload = {
            data: {
                type: 'items',
                attributes: {
                    displayName: fileName,
                    extension: {
                        type: 'items:autodesk.core:File',
                        version: '1.0'
                    }
                },
                relationships: {
                    tip: {
                        data: {
                            type: 'versions',
                            id: '1'
                        }
                    },
                    parent: {
                        data: {
                            type: 'folders',
                            id: folderId
                        }
                    }
                }
            },
            included: [{
                type: 'versions',
                id: '1',
                attributes: {
                    name: fileName,
                    extension: {
                        type: 'versions:autodesk.core:File',
                        version: '1.0'
                    }
                },
                relationships: {
                    storage: {
                        data: {
                            type: 'objects',
                            id: objectId
                        }
                    }
                }
            }]
        };
        
        try {
            const response = await this.httpClient.post(
                `/data/v1/projects/${projectId}/items`,
                payload,
                {
                    headers: {
                        'Content-Type': 'application/vnd.api+json'
                    }
                }
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to create item: ${response.statusText}`,
                    response.status
                );
            }
            
            this.logger.info('Item created', {
                fileName,
                itemId: response.data.data.id
            });
            
            return response.data.data as ItemData;
            
        } catch (error) {
            this.logger.error('Failed to create item', {
                projectId,
                fileName,
                error
            });
            throw error;
        }
    }
    
    /**
     * Creates new version of existing item
     */
    public async createVersion(
        projectId: string, 
        itemId: string, 
        objectId: string, 
        fileName: string
    ): Promise<VersionData> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        Validator.validate(itemId, { type: 'string', required: true }, 'itemId');
        Validator.validate(objectId, { type: 'string', required: true }, 'objectId');
        Validator.validate(fileName, { type: 'string', required: true }, 'fileName');
        
        this.logger.info('Creating new version', {
            projectId,
            itemId,
            fileName
        });
        
        const payload = {
            data: {
                type: 'versions',
                attributes: {
                    name: fileName,
                    extension: {
                        type: 'versions:autodesk.core:File',
                        version: '1.0'
                    }
                },
                relationships: {
                    item: {
                        data: {
                            type: 'items',
                            id: itemId
                        }
                    },
                    storage: {
                        data: {
                            type: 'objects',
                            id: objectId
                        }
                    }
                }
            }
        };
        
        try {
            const response = await this.httpClient.post(
                `/data/v1/projects/${projectId}/versions`,
                payload,
                {
                    headers: {
                        'Content-Type': 'application/vnd.api+json'
                    }
                }
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Failed to create version: ${response.statusText}`,
                    response.status
                );
            }
            
            this.logger.info('Version created', {
                fileName,
                versionId: response.data.data.id
            });
            
            return response.data.data as VersionData;
            
        } catch (error) {
            this.logger.error('Failed to create version', {
                projectId,
                itemId,
                error
            });
            throw error;
        }
    }
    
    // ===========================
    // FILE DOWNLOAD
    // ===========================
    
    /**
     * Downloads a file
     */
    public async downloadFile(downloadUrl: string, options: DownloadOptions = {}): Promise<Blob> {
        Validator.validate(downloadUrl, { type: 'url', required: true }, 'downloadUrl');
        
        const {
            onProgress = null,
            timeout = config.get('dataManagement.downloadTimeout', 60000)
        } = options;
        
        this.logger.info('Starting file download', { downloadUrl });
        
        try {
            const response = await this.perfLogger.measure('download-file', () =>
                this.httpClient.get(downloadUrl, {
                    responseType: 'blob',
                    timeout,
                    onProgress
                })
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Download failed: ${response.statusText}`,
                    response.status
                );
            }
            
            this.logger.info('File downloaded successfully');
            
            return response.data as Blob;
            
        } catch (error) {
            this.logger.error('File download failed', error);
            throw error;
        }
    }
    
    // ===========================
    // SEARCH
    // ===========================
    
    /**
     * Searches for items
     */
    public async searchItems(
        projectId: string, 
        filters: Record<string, any> = {}
    ): Promise<ItemData[]> {
        Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
        
        this.logger.info('Searching items', { projectId, filters });
        
        try {
            const params: Record<string, any> = {};
            
            Object.entries(filters).forEach(([key, value]) => {
                if (value !== undefined && value !== null) {
                    params[`filter[${key}]`] = value;
                }
            });
            
            const response = await this.httpClient.get(
                `/data/v1/projects/${projectId}/items:search`,
                { params }
            );
            
            if (!response.isSuccess()) {
                throw new NetworkError(
                    `Search failed: ${response.statusText}`,
                    response.status
                );
            }
            
            const results = response.data.data as ItemData[] || [];
            
            this.logger.info(`Found ${results.length} items`, { projectId });
            
            return results;
            
        } catch (error) {
            this.logger.error('Search failed', { projectId, filters, error });
            throw error;
        }
    }
    
    /**
     * Gets active uploads
     */
    public getActiveUploads(): Map<string, ActiveUpload> {
        return new Map(this.activeUploads);
    }
    
    /**
     * Cancels active upload tracking
     */
    public cancelUpload(uploadId: string): void {
        if (this.activeUploads.has(uploadId)) {
            this.activeUploads.delete(uploadId);
            this.logger.info('Upload tracking cancelled', { uploadId });
        }
    }
}

// Create singleton instance
export const dataManagementClient = new DataManagementClient();

// Export default
export default DataManagementClient;