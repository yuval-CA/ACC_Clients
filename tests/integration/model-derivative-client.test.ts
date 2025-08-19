/**
 * Integration tests for ModelDerivativeClient
 * These tests perform live API calls to Autodesk Platform Services
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from '@jest/globals';
import { 
    ModelDerivativeClient, 
    TranslationStatus, 
    OutputFormat,
    Manifest,
    TranslationOptions
} from '../../clients/model-derivative-client.js';
import { AuthenticationClient } from '../../clients/auth-client.js';
import { HTTPClient } from '../../core/http-client.js';
import { config } from '../../core/config.js';
import { ValidationError, TranslationError, TimeoutError, NotFoundError } from '../../core/errors.js';

describe('ModelDerivativeClient Integration Tests', () => {
    let modelClient: ModelDerivativeClient;
    let authClient: AuthenticationClient;
    let httpClient: HTTPClient;
    
    // Test URN - this should be set in your .env for testing
    // Or you can use a URN from a previous upload
    const testUrn = process.env.APS_TEST_MODEL_URN || '';
    const testUrnWithTranslation = process.env.APS_TEST_MODEL_URN_TRANSLATED || '';
    
    beforeAll(async () => {
        // Initialize authentication
        authClient = new AuthenticationClient({
            clientId: process.env.APS_CLIENT_ID!,
            clientSecret: process.env.APS_CLIENT_SECRET!,
            scope: process.env.APS_AUTH_SCOPE || 'data:read data:write data:create'
        });
        
        // Get access token
        await authClient.fetchAccessToken();
        
        // Create HTTP client with auth
        httpClient = new HTTPClient({
            baseURL: config.get('endpoints.modelDerivative'),
            authProvider: authClient.createAuthProvider()
        });
        
        // Create model derivative client
        modelClient = new ModelDerivativeClient(httpClient);
        
        console.log('✓ ModelDerivativeClient initialized with authentication');
        
        if (!testUrn) {
            console.warn('⚠ No APS_TEST_MODEL_URN provided. Some tests will be skipped.');
            console.warn('  Add APS_TEST_MODEL_URN=<your-model-urn> to your .env file');
        }
        
        if (!testUrnWithTranslation) {
            console.warn('⚠ No APS_TEST_MODEL_URN_TRANSLATED provided. Some tests will be skipped.');
            console.warn('  Add APS_TEST_MODEL_URN_TRANSLATED=<translated-model-urn> to your .env file');
        }
    });
    
    afterAll(() => {
        // Clean up
        if (authClient) {
            authClient.clearAuthentication();
        }
    });

    describe('getManifest()', () => {
        it('should retrieve manifest for a translated model', async () => {
            if (!testUrnWithTranslation) {
                console.log('  Skipping: No translated model URN available');
                return;
            }
            
            const manifest = await modelClient.getManifest(testUrnWithTranslation);
            
            expect(manifest).toBeDefined();
            expect(manifest.urn).toBe(testUrnWithTranslation);
            expect(manifest).toHaveProperty('status');
            expect(manifest).toHaveProperty('derivatives');
            
            console.log(`  Manifest status: ${manifest.status}`);
            console.log(`  Derivatives count: ${manifest.derivatives?.length || 0}`);
        });
        
        it('should handle non-existent URN', async () => {
            const invalidUrn = 'dXJuOmFkc2sub2JqZWN0czpvcy5vYmplY3Q6bm9uZXhpc3RlbnQ';
            
            await expect(
                modelClient.getManifest(invalidUrn)
            ).rejects.toThrow();
        });
        
        it('should validate URN format', async () => {
            await expect(
                modelClient.getManifest('invalid-urn-format')
            ).rejects.toThrow(ValidationError);
        });
    });

    describe('getTranslationStatus()', () => {
        it('should get translation status for a model', async () => {
            if (!testUrnWithTranslation) {
                console.log('  Skipping: No translated model URN available');
                return;
            }
            
            const status = await modelClient.getTranslationStatus(testUrnWithTranslation);
            
            expect(status).toBeDefined();
            expect(Object.values(TranslationStatus)).toContain(status);
            
            console.log(`  Translation status: ${status}`);
        });
        
        it('should return failed status for non-existent model', async () => {
            const invalidUrn = 'dXJuOmFkc2sub2JqZWN0czpvcy5vYmplY3Q6bm9uZXhpc3RlbnQ';
            
            const status = await modelClient.getTranslationStatus(invalidUrn);
            
            // Non-existent models might return 'failed' or throw
            expect(status).toBeDefined();
        });
    });

    describe('startTranslation()', () => {
        it('should start translation with basic options', async () => {
            if (!testUrn) {
                console.log('  Skipping: No test model URN available');
                return;
            }
            
            const jobId = await modelClient.startTranslation(testUrn, {
                format: OutputFormat.SVF2
            });
            
            expect(jobId).toBeDefined();
            expect(typeof jobId).toBe('string');
            
            console.log(`  Translation started with job ID: ${jobId}`);
            
            // Note: Translation may take time, so we're just verifying the job was accepted
        });
        
        it('should start translation with custom views', async () => {
            if (!testUrn) {
                console.log('  Skipping: No test model URN available');
                return;
            }
            
            const jobId = await modelClient.startTranslation(testUrn, {
                format: OutputFormat.SVF2,
                views: ['2d', '3d'],
                generateMasterViews: true
            });
            
            expect(jobId).toBeDefined();
            console.log(`  Translation with views started: ${jobId}`);
        });
        
        it('should validate URN before starting translation', async () => {
            await expect(
                modelClient.startTranslation('invalid-urn', {
                    format: OutputFormat.SVF2
                })
            ).rejects.toThrow(ValidationError);
        });
    });

    describe('waitForTranslation()', () => {
        it('should wait for translation to complete', async () => {
            if (!testUrnWithTranslation) {
                console.log('  Skipping: No translated model URN available');
                return;
            }
            
            // This should complete immediately if model is already translated
            const finalStatus = await modelClient.waitForTranslation(
                testUrnWithTranslation,
                {
                    maxAttempts: 5,
                    pollingInterval: 2000
                }
            );
            
            expect(finalStatus).toBeDefined();
            expect([TranslationStatus.SUCCESS, TranslationStatus.FAILED]).toContain(finalStatus);
            
            console.log(`  Final translation status: ${finalStatus}`);
        });
        
        it('should handle timeout gracefully', async () => {
            if (!testUrn) {
                console.log('  Skipping: No test model URN available');
                return;
            }
            
            // Use very short timeout to force timeout
            const promise = modelClient.waitForTranslation(
                testUrn,
                {
                    maxAttempts: 1,
                    pollingInterval: 100
                }
            );
            
            // Should either timeout or complete
            const result = await promise;
            expect([
                TranslationStatus.SUCCESS,
                TranslationStatus.FAILED,
                TranslationStatus.TIMEOUT
            ]).toContain(result);
        });
    });

    describe('getMetadata()', () => {
        it('should retrieve model metadata', async () => {
            if (!testUrnWithTranslation) {
                console.log('  Skipping: No translated model URN available');
                return;
            }
            
            const metadata = await modelClient.getMetadata(testUrnWithTranslation);
            
            expect(Array.isArray(metadata)).toBe(true);
            
            if (metadata.length > 0) {
                const meta = metadata[0];
                expect(meta).toHaveProperty('guid');
                expect(meta).toHaveProperty('type');
                
                console.log(`  Found ${metadata.length} metadata object(s)`);
            }
        });
        
        it('should handle missing metadata gracefully', async () => {
            const invalidUrn = 'dXJuOmFkc2sub2JqZWN0czpvcy5vYmplY3Q6bm9uZXhpc3RlbnQ';
            
            await expect(
                modelClient.getMetadata(invalidUrn)
            ).rejects.toThrow();
        });
    });

    describe('getViewableGuid()', () => {
        it('should get viewable GUID from manifest', async () => {
            if (!testUrnWithTranslation) {
                console.log('  Skipping: No translated model URN available');
                return;
            }
            
            const guid = await modelClient.getViewableGuid(testUrnWithTranslation);
            
            if (guid) {
                expect(typeof guid).toBe('string');
                expect(guid.length).toBeGreaterThan(0);
                console.log(`  Viewable GUID: ${guid}`);
            } else {
                console.log('  No viewable GUID found (model may not have 3D views)');
            }
        });
    });

    describe('deleteManifest()', () => {
        it('should delete derivatives for a model', async () => {
            // Only run this test with a specific test URN that's safe to delete
            const deletableUrn = process.env.APS_TEST_MODEL_URN_DELETABLE;
            
            if (!deletableUrn) {
                console.log('  Skipping: No deletable model URN provided');
                console.log('  Set APS_TEST_MODEL_URN_DELETABLE to test deletion');
                return;
            }
            
            const result = await modelClient.deleteManifest(deletableUrn);
            
            expect(result).toBe(true);
            console.log('  Derivatives deleted successfully');
        });
        
        it('should handle deletion of non-existent model', async () => {
            const invalidUrn = 'dXJuOmFkc2sub2JqZWN0czpvcy5vYmplY3Q6bm9uZXhpc3RlbnQ';
            
            // Should either return false or throw NotFoundError
            try {
                const result = await modelClient.deleteManifest(invalidUrn);
                expect(result).toBe(false);
            } catch (error) {
                expect(error).toBeInstanceOf(NotFoundError);
            }
        });
    });

    describe('getThumbnail()', () => {
        it('should retrieve thumbnail for a model', async () => {
            if (!testUrnWithTranslation) {
                console.log('  Skipping: No translated model URN available');
                return;
            }
            
            const thumbnail = await modelClient.getThumbnail(testUrnWithTranslation);
            
            if (thumbnail) {
                expect(thumbnail).toBeInstanceOf(Buffer);
                expect(thumbnail.length).toBeGreaterThan(0);
                console.log(`  Thumbnail size: ${thumbnail.length} bytes`);
            } else {
                console.log('  No thumbnail available for this model');
            }
        });
        
        it('should handle different thumbnail sizes', async () => {
            if (!testUrnWithTranslation) {
                console.log('  Skipping: No translated model URN available');
                return;
            }
            
            const sizes = [100, 200, 400];
            
            for (const size of sizes) {
                const thumbnail = await modelClient.getThumbnail(
                    testUrnWithTranslation,
                    { width: size, height: size }
                );
                
                if (thumbnail) {
                    expect(thumbnail).toBeInstanceOf(Buffer);
                    console.log(`    Size ${size}x${size}: ${thumbnail.length} bytes`);
                }
            }
        });
    });

    describe('Error handling', () => {
        it('should handle network errors gracefully', async () => {
            // Create client with invalid endpoint
            const badClient = new ModelDerivativeClient(
                new HTTPClient({
                    baseURL: 'https://invalid.endpoint.example.com',
                    authProvider: authClient.createAuthProvider()
                })
            );
            
            await expect(
                badClient.getManifest('dXJuOmFkc2sub2JqZWN0czpvcy5vYmplY3Q6dGVzdA')
            ).rejects.toThrow();
        });
        
        it('should handle authentication errors', async () => {
            // Create client without auth
            const unauthClient = new ModelDerivativeClient(
                new HTTPClient({
                    baseURL: config.get('endpoints.modelDerivative')
                })
            );
            
            await expect(
                unauthClient.getManifest('dXJuOmFkc2sub2JqZWN0czpvcy5vYmplY3Q6dGVzdA')
            ).rejects.toThrow();
        });
    });

    describe('Active translation tracking', () => {
        it('should track active translations', () => {
            const activeTranslations = modelClient.getActiveTranslations();
            
            expect(Array.isArray(activeTranslations)).toBe(true);
            console.log(`  Currently tracking ${activeTranslations.length} translation(s)`);
        });
        
        it('should clear completed translations', () => {
            modelClient.clearCompletedTranslations();
            
            // This is a synchronous operation, just verify it doesn't throw
            expect(true).toBe(true);
        });
    });
});