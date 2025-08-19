/**
 * Integration tests for BIM360Client
 * These tests perform live API calls to Autodesk Platform Services
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from '@jest/globals';
import { 
    BIM360Client,
    IssueStatus,
    IssuePriority,
    RFIStatus,
    IssueData,
    IssueResult
} from '../../clients/bim360-client.js';
import { AuthenticationClient } from '../../clients/auth-client.js';
import { HTTPClient } from '../../core/http-client.js';
import { config } from '../../core/config.js';
import { ValidationError, NotFoundError, NetworkError } from '../../core/errors.js';

describe('BIM360Client Integration Tests', () => {
    let bim360Client: BIM360Client;
    let authClient: AuthenticationClient;
    let httpClient: HTTPClient;
    
    // Test project/container IDs - these should be set in your .env for testing
    const testProjectId = process.env.APS_TEST_BIM360_PROJECT_ID || '';
    const testContainerId = process.env.APS_TEST_BIM360_CONTAINER_ID || '';
    const testIssueId = process.env.APS_TEST_BIM360_ISSUE_ID || '';
    
    beforeAll(async () => {
        // Initialize authentication
        authClient = new AuthenticationClient({
            clientId: process.env.APS_CLIENT_ID!,
            clientSecret: process.env.APS_CLIENT_SECRET!,
            scope: process.env.APS_AUTH_SCOPE || 'data:read data:write'
        });
        
        // Get access token
        await authClient.fetchAccessToken();
        
        // Create HTTP client with auth
        httpClient = new HTTPClient({
            baseURL: config.get('endpoints.bim360'),
            authProvider: authClient.createAuthProvider()
        });
        
        // Create BIM360 client
        bim360Client = new BIM360Client(httpClient);
        
        console.log('✓ BIM360Client initialized with authentication');
        
        if (!testProjectId || !testContainerId) {
            console.warn('⚠ No BIM360 test project/container IDs provided. Most tests will be skipped.');
            console.warn('  Add the following to your .env file:');
            console.warn('  APS_TEST_BIM360_PROJECT_ID=<your-project-id>');
            console.warn('  APS_TEST_BIM360_CONTAINER_ID=<your-container-id>');
            console.warn('  APS_TEST_BIM360_ISSUE_ID=<an-existing-issue-id>');
        }
    });
    
    afterAll(() => {
        // Clean up
        if (authClient) {
            authClient.clearAuthentication();
        }
    });

    describe('getIssues()', () => {
        it('should retrieve issues for a container', async () => {
            if (!testContainerId) {
                console.log('  Skipping: No container ID available');
                return;
            }
            
            const response = await bim360Client.getIssues(testContainerId);
            
            expect(response).toBeDefined();
            expect(response.results).toBeDefined();
            expect(Array.isArray(response.results)).toBe(true);
            
            console.log(`  Found ${response.results.length} issue(s)`);
            
            if (response.results.length > 0) {
                const issue = response.results[0];
                expect(issue).toHaveProperty('id');
                expect(issue).toHaveProperty('type');
                expect(issue).toHaveProperty('attributes');
                expect(issue.attributes).toHaveProperty('title');
                expect(issue.attributes).toHaveProperty('status');
            }
        });
        
        it('should filter issues by status', async () => {
            if (!testContainerId) {
                console.log('  Skipping: No container ID available');
                return;
            }
            
            const response = await bim360Client.getIssues(testContainerId, {
                filterStatus: IssueStatus.OPEN
            });
            
            expect(response.results).toBeDefined();
            
            // All returned issues should have open status
            response.results.forEach(issue => {
                expect(issue.attributes.status).toBe(IssueStatus.OPEN);
            });
            
            console.log(`  Found ${response.results.length} open issue(s)`);
        });
        
        it('should handle pagination', async () => {
            if (!testContainerId) {
                console.log('  Skipping: No container ID available');
                return;
            }
            
            const response = await bim360Client.getIssues(testContainerId, {
                limit: 5,
                offset: 0
            });
            
            expect(response.results).toBeDefined();
            expect(response.results.length).toBeLessThanOrEqual(5);
            
            if (response.pagination) {
                expect(response.pagination.limit).toBe(5);
                expect(response.pagination.offset).toBe(0);
                console.log(`  Total issues: ${response.pagination.totalResults}`);
            }
        });
        
        it('should sort issues', async () => {
            if (!testContainerId) {
                console.log('  Skipping: No container ID available');
                return;
            }
            
            const response = await bim360Client.getIssues(testContainerId, {
                sortBy: 'created_at',
                sortOrder: 'desc'
            });
            
            expect(response.results).toBeDefined();
            
            // Verify sorting if we have multiple issues
            if (response.results.length > 1) {
                for (let i = 1; i < response.results.length; i++) {
                    const prevDate = new Date(response.results[i - 1].attributes.created_at);
                    const currDate = new Date(response.results[i].attributes.created_at);
                    expect(prevDate.getTime()).toBeGreaterThanOrEqual(currDate.getTime());
                }
            }
        });
    });

    describe('getIssue()', () => {
        it('should retrieve a specific issue', async () => {
            if (!testContainerId || !testIssueId) {
                console.log('  Skipping: No container/issue ID available');
                return;
            }
            
            const issue = await bim360Client.getIssue(testContainerId, testIssueId);
            
            expect(issue).toBeDefined();
            expect(issue.id).toBe(testIssueId);
            expect(issue).toHaveProperty('attributes');
            expect(issue.attributes).toHaveProperty('title');
            
            console.log(`  Retrieved issue: "${issue.attributes.title}"`);
        });
        
        it('should handle non-existent issue', async () => {
            if (!testContainerId) {
                console.log('  Skipping: No container ID available');
                return;
            }
            
            await expect(
                bim360Client.getIssue(testContainerId, 'non-existent-issue-id')
            ).rejects.toThrow();
        });
    });

    describe('createIssue()', () => {
        it('should create a new issue', async () => {
            if (!testContainerId) {
                console.log('  Skipping: No container ID available');
                return;
            }
            
            const issueData: IssueData = {
                title: `Test Issue - ${new Date().toISOString()}`,
                description: 'This is a test issue created by integration tests',
                status: IssueStatus.OPEN,
                priority: IssuePriority.NORMAL
            };
            
            const createdIssue = await bim360Client.createIssue(testContainerId, issueData);
            
            expect(createdIssue).toBeDefined();
            expect(createdIssue).toHaveProperty('id');
            expect(createdIssue.attributes.title).toBe(issueData.title);
            expect(createdIssue.attributes.description).toBe(issueData.description);
            
            console.log(`  Created issue with ID: ${createdIssue.id}`);
            
            // Clean up - close the issue
            try {
                await bim360Client.updateIssue(testContainerId, createdIssue.id, {
                    status: IssueStatus.CLOSED
                });
                console.log('  Issue closed for cleanup');
            } catch (error) {
                console.warn('  Failed to close test issue:', error);
            }
        });
        
        it('should validate required fields', async () => {
            if (!testContainerId) {
                console.log('  Skipping: No container ID available');
                return;
            }
            
            const invalidData = {} as IssueData;
            
            await expect(
                bim360Client.createIssue(testContainerId, invalidData)
            ).rejects.toThrow(ValidationError);
        });
    });

    describe('updateIssue()', () => {
        let testCreatedIssueId: string | null = null;
        
        beforeEach(async () => {
            // Create a test issue for update tests
            if (testContainerId) {
                try {
                    const issue = await bim360Client.createIssue(testContainerId, {
                        title: `Update Test - ${Date.now()}`,
                        status: IssueStatus.OPEN
                    });
                    testCreatedIssueId = issue.id;
                } catch (error) {
                    console.warn('  Failed to create test issue for updates:', error);
                }
            }
        });
        
        afterEach(async () => {
            // Clean up created issue
            if (testContainerId && testCreatedIssueId) {
                try {
                    await bim360Client.updateIssue(testContainerId, testCreatedIssueId, {
                        status: IssueStatus.VOID
                    });
                } catch (error) {
                    // Ignore cleanup errors
                }
            }
        });
        
        it('should update issue status', async () => {
            if (!testContainerId || !testCreatedIssueId) {
                console.log('  Skipping: No container/issue available');
                return;
            }
            
            const updated = await bim360Client.updateIssue(
                testContainerId, 
                testCreatedIssueId,
                {
                    status: IssueStatus.IN_PROGRESS
                }
            );
            
            expect(updated).toBeDefined();
            expect(updated.attributes.status).toBe(IssueStatus.IN_PROGRESS);
            
            console.log('  Issue status updated successfully');
        });
        
        it('should update multiple fields', async () => {
            if (!testContainerId || !testCreatedIssueId) {
                console.log('  Skipping: No container/issue available');
                return;
            }
            
            const updates = {
                description: 'Updated description',
                priority: IssuePriority.HIGH
            };
            
            const updated = await bim360Client.updateIssue(
                testContainerId,
                testCreatedIssueId,
                updates
            );
            
            expect(updated).toBeDefined();
            expect(updated.attributes.description).toBe(updates.description);
            expect(updated.attributes.priority).toBe(updates.priority);
        });
    });

    describe('batchUpdateIssues()', () => {
        it('should update multiple issues', async () => {
            if (!testContainerId) {
                console.log('  Skipping: No container ID available');
                return;
            }
            
            // First create some test issues
            const issueIds: string[] = [];
            
            try {
                for (let i = 0; i < 3; i++) {
                    const issue = await bim360Client.createIssue(testContainerId, {
                        title: `Batch Test ${i} - ${Date.now()}`,
                        status: IssueStatus.OPEN
                    });
                    issueIds.push(issue.id);
                }
                
                // Batch update them
                const updates = issueIds.map(id => ({
                    issueId: id,
                    updates: { status: IssueStatus.IN_REVIEW }
                }));
                
                const results = await bim360Client.batchUpdateIssues(testContainerId, updates);
                
                expect(results).toBeDefined();
                expect(results.successful.length).toBe(issueIds.length);
                expect(results.failed.length).toBe(0);
                
                console.log(`  Successfully updated ${results.successful.length} issues`);
                
            } finally {
                // Clean up
                for (const id of issueIds) {
                    try {
                        await bim360Client.updateIssue(testContainerId, id, {
                            status: IssueStatus.VOID
                        });
                    } catch (error) {
                        // Ignore cleanup errors
                    }
                }
            }
        });
    });

    describe('getRFIs()', () => {
        it('should retrieve RFIs for a project', async () => {
            if (!testProjectId) {
                console.log('  Skipping: No project ID available');
                return;
            }
            
            const rfis = await bim360Client.getRFIs(testProjectId);
            
            expect(Array.isArray(rfis)).toBe(true);
            console.log(`  Found ${rfis.length} RFI(s)`);
            
            if (rfis.length > 0) {
                const rfi = rfis[0];
                expect(rfi).toHaveProperty('id');
                expect(rfi).toHaveProperty('title');
                expect(rfi).toHaveProperty('status');
            }
        });
    });

    describe('getProjectUsers()', () => {
        it('should retrieve project users', async () => {
            if (!testProjectId) {
                console.log('  Skipping: No project ID available');
                return;
            }
            
            const users = await bim360Client.getProjectUsers(testProjectId);
            
            expect(Array.isArray(users)).toBe(true);
            console.log(`  Found ${users.length} user(s)`);
            
            if (users.length > 0) {
                const user = users[0];
                expect(user).toHaveProperty('id');
                expect(user).toHaveProperty('email');
            }
        });
    });

    describe('Error handling', () => {
        it('should handle invalid container ID', async () => {
            await expect(
                bim360Client.getIssues('invalid-container-id')
            ).rejects.toThrow(ValidationError);
        });
        
        it('should handle network errors gracefully', async () => {
            // Create client with invalid endpoint
            const badClient = new BIM360Client(
                new HTTPClient({
                    baseURL: 'https://invalid.endpoint.example.com',
                    authProvider: authClient.createAuthProvider()
                })
            );
            
            await expect(
                badClient.getIssues('b.1234567890abcdef')
            ).rejects.toThrow(NetworkError);
        });
        
        it('should handle authentication errors', async () => {
            // Create client without auth
            const unauthClient = new BIM360Client(
                new HTTPClient({
                    baseURL: config.get('endpoints.bim360')
                })
            );
            
            if (testContainerId) {
                await expect(
                    unauthClient.getIssues(testContainerId)
                ).rejects.toThrow();
            }
        });
    });
});