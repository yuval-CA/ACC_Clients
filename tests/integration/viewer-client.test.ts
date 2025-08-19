/**
 * Integration tests for ViewerClient
 * Note: These tests verify the client initialization and configuration
 * Actual viewer rendering requires a browser environment
 */

import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import { 
    ViewerClient,
    ViewerConfig,
    ViewerEvents,
    InitializationOptions
} from '../../clients/viewer-client.js';
import { AuthenticationClient } from '../../clients/auth-client.js';
import { ValidationError, ViewerError } from '../../core/errors.js';

describe('ViewerClient Integration Tests', () => {
    let viewerClient: ViewerClient;
    let authClient: AuthenticationClient;
    
    // Test URN for viewer - should be a translated model
    const testUrn = process.env.APS_TEST_MODEL_URN_TRANSLATED || '';
    
    beforeAll(async () => {
        // Initialize authentication
        authClient = new AuthenticationClient({
            clientId: process.env.APS_CLIENT_ID!,
            clientSecret: process.env.APS_CLIENT_SECRET!,
            scope: process.env.APS_AUTH_SCOPE || 'data:read viewables:read'
        });
        
        // Get access token
        await authClient.fetchAccessToken();
        
        // Create viewer client
        viewerClient = new ViewerClient();
        
        console.log('✓ ViewerClient initialized');
        
        if (!testUrn) {
            console.warn('⚠ No APS_TEST_MODEL_URN_TRANSLATED provided. Some tests will be skipped.');
        }
    });
    
    afterAll(() => {
        // Clean up
        if (authClient) {
            authClient.clearAuthentication();
        }
        if (viewerClient) {
            viewerClient.destroy();
        }
    });

    describe('Client initialization', () => {
        it('should create viewer client instance', () => {
            expect(viewerClient).toBeDefined();
            expect(viewerClient).toBeInstanceOf(ViewerClient);
        });
        
        it('should have correct default configuration', () => {
            const config = viewerClient.getConfig();
            
            expect(config).toBeDefined();
            expect(config.extensions).toEqual([]);
            expect(config.startOnInitialize).toBe(true);
        });
        
        it('should update configuration', () => {
            const newConfig: ViewerConfig = {
                extensions: ['Autodesk.DocumentBrowser'],
                theme: 'dark-theme'
            };
            
            viewerClient.setConfig(newConfig);
            const updatedConfig = viewerClient.getConfig();
            
            expect(updatedConfig.extensions).toContain('Autodesk.DocumentBrowser');
            expect(updatedConfig.theme).toBe('dark-theme');
        });
    });

    describe('Initialization options', () => {
        it('should create proper initialization options', () => {
            const initOptions = viewerClient.createInitOptions(
                authClient.getAuthCallback()
            );
            
            expect(initOptions).toBeDefined();
            expect(initOptions).toHaveProperty('getAccessToken');
            expect(typeof initOptions.getAccessToken).toBe('function');
            expect(initOptions.env).toBe('AutodeskProduction');
        });
        
        it('should handle custom environment', () => {
            const initOptions = viewerClient.createInitOptions(
                authClient.getAuthCallback(),
                { env: 'AutodeskStaging' }
            );
            
            expect(initOptions.env).toBe('AutodeskStaging');
        });
    });

    describe('URN validation', () => {
        it('should validate correct URN format', () => {
            const validUrn = 'dXJuOmFkc2sub2JqZWN0czpvcy5vYmplY3Q6dGVzdC9tb2RlbC5ydnQ';
            
            expect(() => {
                viewerClient.validateUrn(validUrn);
            }).not.toThrow();
        });
        
        it('should reject invalid URN format', () => {
            const invalidUrn = 'not-a-valid-urn';
            
            expect(() => {
                viewerClient.validateUrn(invalidUrn);
            }).toThrow(ValidationError);
        });
        
        it('should handle empty URN', () => {
            expect(() => {
                viewerClient.validateUrn('');
            }).toThrow(ValidationError);
        });
    });

    describe('Event management', () => {
        it('should register event listeners', () => {
            const callback = jest.fn();
            
            viewerClient.on(ViewerEvents.GEOMETRY_LOADED, callback);
            
            // Verify listener is registered (internal state check)
            expect(viewerClient.hasListener(ViewerEvents.GEOMETRY_LOADED)).toBe(true);
        });
        
        it('should unregister event listeners', () => {
            const callback = jest.fn();
            
            viewerClient.on(ViewerEvents.SELECTION_CHANGED, callback);
            viewerClient.off(ViewerEvents.SELECTION_CHANGED, callback);
            
            expect(viewerClient.hasListener(ViewerEvents.SELECTION_CHANGED)).toBe(false);
        });
        
        it('should handle multiple listeners for same event', () => {
            const callback1 = jest.fn();
            const callback2 = jest.fn();
            
            viewerClient.on(ViewerEvents.CAMERA_CHANGE, callback1);
            viewerClient.on(ViewerEvents.CAMERA_CHANGE, callback2);
            
            expect(viewerClient.hasListener(ViewerEvents.CAMERA_CHANGE)).toBe(true);
            
            // Clean up
            viewerClient.off(ViewerEvents.CAMERA_CHANGE, callback1);
            viewerClient.off(ViewerEvents.CAMERA_CHANGE, callback2);
        });
    });

    describe('State management', () => {
        it('should track loading state', () => {
            expect(viewerClient.isLoading()).toBe(false);
        });
        
        it('should track current URN', () => {
            const currentUrn = viewerClient.getCurrentUrn();
            expect(currentUrn === null || typeof currentUrn === 'string').toBe(true);
        });
        
        it('should get loaded models', () => {
            const models = viewerClient.getLoadedModels();
            expect(Array.isArray(models)).toBe(true);
        });
    });

    describe('Extension management', () => {
        it('should handle extension configuration', () => {
            const extensions = ['Autodesk.Viewing.MarkupsCore'];
            
            viewerClient.setConfig({ extensions });
            const config = viewerClient.getConfig();
            
            expect(config.extensions).toEqual(extensions);
        });
        
        it('should validate extension names', () => {
            const invalidExtensions = ['', null, undefined] as any[];
            
            invalidExtensions.forEach(ext => {
                expect(() => {
                    viewerClient.setConfig({ extensions: [ext] });
                }).toThrow();
            });
        });
    });

    describe('Helper methods', () => {
        it('should generate document URN', () => {
            const modelUrn = 'dXJuOmFkc2sub2JqZWN0czpvcy5vYmplY3Q6dGVzdC9tb2RlbC5ydnQ';
            const docUrn = viewerClient.getDocumentUrn(modelUrn);
            
            expect(docUrn).toBe(`urn:${modelUrn}`);
        });
        
        it('should create default load options', () => {
            const options = viewerClient.createDefaultLoadOptions();
            
            expect(options).toBeDefined();
            expect(options.waitForGeometry).toBe(true);
            expect(options.timeout).toBeGreaterThan(0);
        });
    });

    describe('Error handling', () => {
        it('should handle invalid configurations gracefully', () => {
            const invalidConfig = {
                extensions: 'not-an-array' as any
            };
            
            expect(() => {
                viewerClient.setConfig(invalidConfig);
            }).toThrow();
        });
        
        it('should validate required callbacks', () => {
            const initOptions = viewerClient.createInitOptions(null as any);
            
            // Should provide a default or throw
            expect(initOptions.getAccessToken).toBeDefined();
        });
    });

    describe('Viewer lifecycle', () => {
        it('should handle destroy gracefully', () => {
            const tempClient = new ViewerClient();
            
            // Should not throw even if viewer not initialized
            expect(() => {
                tempClient.destroy();
            }).not.toThrow();
        });
        
        it('should clear state on destroy', () => {
            const tempClient = new ViewerClient();
            tempClient.setConfig({ extensions: ['test'] });
            
            tempClient.destroy();
            
            // State should be cleared
            expect(tempClient.isLoading()).toBe(false);
            expect(tempClient.getCurrentUrn()).toBeNull();
        });
    });

    describe('Browser environment checks', () => {
        it('should detect non-browser environment', () => {
            // In Node.js test environment, browser APIs won't be available
            expect(typeof window).toBe('undefined');
            expect(typeof document).toBe('undefined');
            
            // ViewerClient should handle this gracefully
            expect(viewerClient.isBrowserEnvironment()).toBe(false);
        });
    });

    describe('Model loading preparation', () => {
        it('should prepare load parameters', () => {
            if (!testUrn) {
                console.log('  Skipping: No test URN available');
                return;
            }
            
            const loadParams = viewerClient.prepareLoadParameters(testUrn);
            
            expect(loadParams).toBeDefined();
            expect(loadParams).toHaveProperty('urn');
            expect(loadParams.urn).toContain(testUrn);
        });
        
        it('should handle load options merging', () => {
            if (!testUrn) {
                console.log('  Skipping: No test URN available');
                return;
            }
            
            const customOptions = {
                timeout: 5000,
                waitForGeometry: false
            };
            
            const params = viewerClient.prepareLoadParameters(testUrn, customOptions);
            
            expect(params.options.timeout).toBe(5000);
            expect(params.options.waitForGeometry).toBe(false);
        });
    });

    describe('Singleton pattern', () => {
        it('should maintain single instance', () => {
            const instance1 = ViewerClient.getInstance();
            const instance2 = ViewerClient.getInstance();
            
            expect(instance1).toBe(instance2);
        });
        
        it('should reset instance after destroy', () => {
            const instance1 = ViewerClient.getInstance();
            instance1.destroy();
            
            const instance2 = ViewerClient.getInstance();
            
            // Should be a new instance after destroy
            expect(instance1).not.toBe(instance2);
        });
    });
});