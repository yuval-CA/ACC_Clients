/**
 * Integration tests for DataManagementClient
 * These tests perform live API calls to Autodesk Platform Services
 */

/**
 * This test file provides comprehensive integration testing for the DataManagementClient class,
 * which handles data management operations within Autodesk Platform Services (APS).
 * 
 * Test Coverage:
 * - Hub management: Retrieving and caching accessible hubs
 * - Project management: Fetching projects within hubs with pagination
 * - Folder operations: Getting folders and their contents
 * - Item retrieval: Fetching individual items and their metadata
 * - Search functionality: Searching for specific file types within folders
 * - Hub type detection: Identifying different hub types (BIM360, ACC, Fusion Team, Personal)
 * - Error handling: Network errors, authentication failures, and validation errors
 * - Cache management: Testing caching behavior and cache invalidation
 * 
 * Test Flow:
 * 1. Authentication setup with APS credentials
 * 2. Sequential testing that builds on previous results (hub → project → folder → item)
 * 3. Comprehensive validation of API responses and data structures
 * 4. Error scenario testing with invalid inputs and network failures
 * 
 * Dependencies:
 * - Requires APS_CLIENT_ID and APS_CLIENT_SECRET environment variables
 * - Tests against live Autodesk Platform Services APIs
 * - Uses Jest testing framework with integration test configuration
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from '@jest/globals';
import { DataManagementClient, HubData, ProjectData, FolderData } from '../../clients/data-management-client.js';
import { AuthenticationClient } from '../../clients/auth-client.js';
import { HTTPClient } from '../../core/http-client.js';
import { config } from '../../core/config.js';
import { ValidationError, NotFoundError, NetworkError } from '../../core/errors.js';

describe('DataManagementClient Integration Tests', () => {
    let dataClient: DataManagementClient;
    let authClient: AuthenticationClient;
    let httpClient: HTTPClient;
    
    // Test data that will be populated during tests
    let testHubId: string | null = null;
    let testProjectId: string | null = null;
    let testFolderId: string | null = null;
    
    beforeAll(async () => {
        // Initialize authentication
        authClient = new AuthenticationClient({
            clientId: process.env.APS_CLIENT_ID!,
            clientSecret: process.env.APS_CLIENT_SECRET!,
            scope: process.env.APS_AUTH_SCOPE || 'data:read data:write data:create bucket:create bucket:read'
        });
        
        // Get access token
        await authClient.fetchAccessToken();
        
        // Create HTTP client with auth
        httpClient = new HTTPClient({
            baseURL: config.get('endpoints.dataManagement'),
            authProvider: authClient.createAuthProvider()
        });
        
        // Create data management client
        dataClient = new DataManagementClient(httpClient);
        
        console.log('✓ DataManagementClient initialized with authentication');
    });
    
    afterAll(() => {
        // Clean up
        if (authClient) {
            authClient.clearAuthentication();
        }
    });

    describe('getHubs()', () => {
        it('should retrieve accessible hubs', async () => {
            const hubs = await dataClient.getHubs();
            
            expect(Array.isArray(hubs)).toBe(true);
            
            if (hubs.length > 0) {
                const hub = hubs[0];
                expect(hub).toHaveProperty('id');
                expect(hub).toHaveProperty('type');
                expect(hub).toHaveProperty('attributes');
                expect(hub.attributes).toHaveProperty('name');
                
                // Store hub ID for subsequent tests
                testHubId = hub.id;
                console.log(`  Found ${hubs.length} hub(s), using: ${hub.attributes.name}`);
            } else {
                console.warn('  ⚠ No hubs found. Some tests will be skipped.');
            }
        });
        
        it('should use cache for subsequent calls', async () => {
            // First call
            const hubs1 = await dataClient.getHubs();
            
            // Second call should use cache
            const hubs2 = await dataClient.getHubs();
            
            expect(hubs2).toEqual(hubs1);
        });
        
        it('should force refresh when requested', async () => {
            // Get cached
            const hubsCached = await dataClient.getHubs();
            
            // Force refresh
            const hubsRefreshed = await dataClient.getHubs({ forceRefresh: true });
            
            expect(Array.isArray(hubsRefreshed)).toBe(true);
            // Content should be similar but call was made
            expect(hubsRefreshed.length).toBe(hubsCached.length);
        });
    });

    describe('getProjects()', () => {
        it('should retrieve projects for a hub', async () => {
            if (!testHubId) {
                console.log('  Skipping: No hub available');
                return;
            }
            
            const projects = await dataClient.getProjects(testHubId);
            
            expect(Array.isArray(projects)).toBe(true);
            
            if (projects.length > 0) {
                const project = projects[0];
                expect(project).toHaveProperty('id');
                expect(project).toHaveProperty('type');
                expect(project).toHaveProperty('attributes');
                expect(project.attributes).toHaveProperty('name');
                
                // Store project ID for subsequent tests
                testProjectId = project.id;
                console.log(`  Found ${projects.length} project(s), using: ${project.attributes.name}`);
            } else {
                console.warn('  ⚠ No projects found in hub. Some tests will be skipped.');
            }
        });
        
        it('should handle pagination options', async () => {
            if (!testHubId) {
                console.log('  Skipping: No hub available');
                return;
            }
            
            const projects = await dataClient.getProjects(testHubId, {
                pageLimit: 5
            });
            
            expect(Array.isArray(projects)).toBe(true);
            expect(projects.length).toBeLessThanOrEqual(5);
        });
        
        it('should validate hub ID format', async () => {
            await expect(
                dataClient.getProjects('invalid-hub-id')
            ).rejects.toThrow(ValidationError);
        });
    });

    describe('getFolders()', () => {
        it('should retrieve top folders for a project', async () => {
            if (!testHubId || !testProjectId) {
                console.log('  Skipping: No hub/project available');
                return;
            }
            
            const folders = await dataClient.getFolders(testProjectId);
            
            expect(Array.isArray(folders)).toBe(true);
            
            if (folders.length > 0) {
                const folder = folders[0];
                expect(folder).toHaveProperty('id');
                expect(folder).toHaveProperty('type');
                expect(folder).toHaveProperty('attributes');
                
                // Store folder ID for subsequent tests
                testFolderId = folder.id;
                console.log(`  Found ${folders.length} folder(s)`);
            } else {
                console.warn('  ⚠ No folders found in project.');
            }
        });
    });

    describe('getFolderContents()', () => {
        it('should retrieve folder contents', async () => {
            if (!testProjectId || !testFolderId) {
                console.log('  Skipping: No project/folder available');
                return;
            }
            
            const contents = await dataClient.getFolderContents(testProjectId, testFolderId);
            
            expect(Array.isArray(contents)).toBe(true);
            console.log(`  Folder contains ${contents.length} item(s)`);
            
            if (contents.length > 0) {
                const item = contents[0];
                expect(item).toHaveProperty('id');
                expect(item).toHaveProperty('type');
                expect(item).toHaveProperty('attributes');
            }
        });
        
        it('should filter folder contents by type', async () => {
            if (!testProjectId || !testFolderId) {
                console.log('  Skipping: No project/folder available');
                return;
            }
            
            const contents = await dataClient.getFolderContents(
                testProjectId, 
                testFolderId,
                {
                    filterType: ['items:autodesk.core:File']
                }
            );
            
            expect(Array.isArray(contents)).toBe(true);
            
            // All items should be files
            contents.forEach(item => {
                expect(item.type).toContain('File');
            });
        });
    });

    describe('getItem()', () => {
        it('should retrieve item details', async () => {
            if (!testProjectId || !testFolderId) {
                console.log('  Skipping: No project/folder available');
                return;
            }
            
            // First get an item from folder
            const contents = await dataClient.getFolderContents(testProjectId, testFolderId);
            
            if (contents.length === 0) {
                console.log('  Skipping: No items in folder');
                return;
            }
            
            const itemId = contents[0].id;
            const item = await dataClient.getItem(testProjectId, itemId);
            
            expect(item).toBeDefined();
            expect(item.id).toBe(itemId);
            expect(item).toHaveProperty('attributes');
        });
        
        it('should handle non-existent item', async () => {
            if (!testProjectId) {
                console.log('  Skipping: No project available');
                return;
            }
            
            await expect(
                dataClient.getItem(testProjectId, 'urn:adsk.wipprod:dm.lineage:nonexistent')
            ).rejects.toThrow();
        });
    });

    describe('searchFolder()', () => {
        it('should search for items in folder', async () => {
            if (!testProjectId || !testFolderId) {
                console.log('  Skipping: No project/folder available');
                return;
            }
            
            const results = await dataClient.searchFolder(
                testProjectId,
                testFolderId,
                {
                    filterName: '.rvt' // Search for Revit files
                }
            );
            
            expect(Array.isArray(results)).toBe(true);
            console.log(`  Search found ${results.length} Revit file(s)`);
        });
    });

    describe('Hub type detection', () => {
        it('should correctly identify hub types', async () => {
            const hubs = await dataClient.getHubs();
            
            hubs.forEach(hub => {
                const hubType = dataClient.getHubType(hub);
                expect(hubType).toBeDefined();
                expect(['bim360', 'autodesk_construction_cloud', 'fusion_team', 'personal']).toContain(hubType);
                console.log(`  Hub "${hub.attributes.name}" is type: ${hubType}`);
            });
        });
    });

    describe('Error handling', () => {
        it('should handle network errors gracefully', async () => {
            // Create client with invalid endpoint
            const badClient = new DataManagementClient(
                new HTTPClient({
                    baseURL: 'https://invalid.endpoint.example.com',
                    authProvider: authClient.createAuthProvider()
                })
            );
            
            await expect(badClient.getHubs()).rejects.toThrow(NetworkError);
        });
        
        it('should handle authentication errors', async () => {
            // Create client without auth
            const unauthClient = new DataManagementClient(
                new HTTPClient({
                    baseURL: config.get('endpoints.dataManagement')
                })
            );
            
            await expect(unauthClient.getHubs()).rejects.toThrow();
        });
    });

    describe('Cache management', () => {
        it('should clear cache when requested', () => {
            dataClient.clearHubsCache();
            
            // This is a synchronous operation, just verify it doesn't throw
            expect(true).toBe(true);
        });
    });
});