/**
 * Integration tests for AuthenticationClient
 * These tests perform live API calls to Autodesk Platform Services
 * 
 * This test suite comprehensively validates the AuthenticationClient's integration
 * with Autodesk Platform Services (APS) authentication APIs. It covers:
 * 
 * Core Authentication:
 * - Token fetching with valid/invalid credentials
 * - Scope-based authentication
 * - Error handling for missing or invalid credentials
 * 
 * Token Management:
 * - Token caching and retrieval
 * - Automatic token refresh when expired
 * - Token validation against APS
 * - Expiry time calculations and management
 * 
 * Advanced Features:
 * - Authorization header generation
 * - Token refresh callbacks
 * - Authentication state management
 * - Concurrent token refresh handling
 * - Viewer authentication callback support
 * 
 * The tests require valid APS_CLIENT_ID and APS_CLIENT_SECRET environment variables
 * and perform actual API calls to verify real-world functionality.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from '@jest/globals';
import { AuthenticationClient, TokenInfo } from '../../clients/auth-client.js';
import { AuthenticationError, ValidationError } from '../../core/errors.js';

describe('AuthenticationClient Integration Tests', () => {
    let authClient: AuthenticationClient;
    let validToken: string | null = null;
    
    // Test configuration from environment
    const clientId = process.env.APS_CLIENT_ID!;
    const clientSecret = process.env.APS_CLIENT_SECRET!;
    const scope = process.env.APS_AUTH_SCOPE || 'data:read data:write data:create bucket:create bucket:read';
    
    beforeAll(() => {
        // Verify credentials are available
        expect(clientId).toBeDefined();
        expect(clientSecret).toBeDefined();
        console.log('Testing with scope:', scope);
    });
    
    beforeEach(() => {
        // Create fresh client for each test
        authClient = new AuthenticationClient({
            clientId,
            clientSecret,
            scope
        });
    });
    
    afterAll(() => {
        // Clean up
        if (authClient) {
            authClient.clearAuthentication();
        }
    });

    describe('fetchAccessToken()', () => {
        it('should successfully fetch access token with valid credentials', async () => {
            const tokenInfo = await authClient.fetchAccessToken();
            
            expect(tokenInfo).toBeDefined();
            expect(tokenInfo.access_token).toBeTruthy();
            expect(tokenInfo.token_type).toBe('Bearer');
            expect(tokenInfo.expires_in).toBeGreaterThan(0);
            expect(tokenInfo.expires_at).toBeGreaterThan(Date.now());
            
            validToken = tokenInfo.access_token;
        });
        
        it('should fail with invalid credentials', async () => {
            const invalidClient = new AuthenticationClient({
                clientId: 'invalid_client_id',
                clientSecret: 'invalid_client_secret',
                scope
            });
            
            await expect(invalidClient.fetchAccessToken()).rejects.toThrow(AuthenticationError);
        });
        
        it('should fail when credentials are missing', async () => {
            const emptyClient = new AuthenticationClient({});
            
            await expect(emptyClient.fetchAccessToken()).rejects.toThrow(ValidationError);
        });
        
        it('should handle different scopes', async () => {
            const limitedScopeClient = new AuthenticationClient({
                clientId,
                clientSecret,
                scope: 'data:read'
            });
            
            const tokenInfo = await limitedScopeClient.fetchAccessToken();
            
            expect(tokenInfo).toBeDefined();
            expect(tokenInfo.access_token).toBeTruthy();
        });
    });

    describe('getAccessToken()', () => {
        it('should return cached token when not expired', async () => {
            // First fetch
            await authClient.fetchAccessToken();
            const firstToken = await authClient.getAccessToken();
            
            // Second call should return same token
            const secondToken = await authClient.getAccessToken();
            
            expect(firstToken).toBe(secondToken);
            expect(firstToken).toBeTruthy();
        });
        
        it('should return null when no token is available', async () => {
            // Clear any existing token first
            authClient.clearAuthentication();
            const token = await authClient.getAccessToken(false);
            
            expect(token).toBeNull();
        });
        
        it('should auto-refresh expired token when autoRefresh is true', async () => {
            // Set a token that expires in 1 second
            authClient.setAccessToken('expired_token', 1);
            
            // Wait for token to expire
            await new Promise(resolve => setTimeout(resolve, 1100));
            
            // Should trigger refresh
            const newToken = await authClient.getAccessToken(true);
            
            expect(newToken).toBeTruthy();
            expect(newToken).not.toBe('expired_token');
        });
    });

    describe('validateToken()', () => {
        beforeEach(async () => {
            // Ensure we have a valid token
            await authClient.fetchAccessToken();
        });
        
        it('should validate a valid token', async () => {
            const isValid = await authClient.validateToken();
            
            expect(isValid).toBe(true);
        });
        
        it('should invalidate an invalid token', async () => {
            const isValid = await authClient.validateToken('invalid_token_12345');
            
            expect(isValid).toBe(false);
        });
        
        it('should return false when no token is provided and none is stored', async () => {
            const emptyClient = new AuthenticationClient({ clientId, clientSecret, scope });
            const isValid = await emptyClient.validateToken();
            
            expect(isValid).toBe(false);
        });
    });

    describe('Token expiry management', () => {
        it('should correctly identify expired tokens', () => {
            authClient.setAccessToken('test_token', 1);
            
            // Wait for token to expire
            const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
            return wait(1100).then(() => {
                expect(authClient.isTokenExpired()).toBe(true);
            });
        });
        
        it('should correctly identify tokens expiring soon', () => {
            // Token expires in 100 seconds
            authClient.setAccessToken('test_token', 100);
            
            // Should be expiring soon with default buffer (300 seconds)
            expect(authClient.isTokenExpiringSoon()).toBe(true);
            
            // Should not be expiring soon with 50 second buffer
            expect(authClient.isTokenExpiringSoon(50)).toBe(false);
        });
        
        it('should correctly calculate remaining token time', async () => {
            await authClient.fetchAccessToken();
            
            const expiryTime = authClient.getTokenExpiryTime();
            
            expect(expiryTime).toBeGreaterThan(0);
            expect(expiryTime).toBeLessThanOrEqual(3600); // Default token lifetime
        });
    });

    describe('getAuthHeaders()', () => {
        it('should return proper authorization headers', async () => {
            await authClient.fetchAccessToken();
            
            const headers = await authClient.getAuthHeaders();
            
            expect(headers).toHaveProperty('Authorization');
            expect(headers.Authorization).toMatch(/^Bearer .+/);
        });
        
        it('should throw error when no token is available', async () => {
            await expect(authClient.getAuthHeaders()).rejects.toThrow(AuthenticationError);
        });
    });

    describe('Token refresh callback', () => {
        it('should call onTokenRefresh callback when token is refreshed', async () => {
            let callbackCalled = false;
            let callbackTokenInfo: TokenInfo | null = null;
            
            const clientWithCallback = new AuthenticationClient({
                clientId,
                clientSecret,
                scope,
                onTokenRefresh: (tokenInfo: TokenInfo) => {
                    callbackCalled = true;
                    callbackTokenInfo = tokenInfo;
                }
            });
            
            await clientWithCallback.fetchAccessToken();
            
            expect(callbackCalled).toBe(true);
            expect(callbackTokenInfo).toBeDefined();
            expect(callbackTokenInfo?.access_token).toBeTruthy();
        });
    });

    describe('Authentication state management', () => {
        it('should clear authentication state', async () => {
            await authClient.fetchAccessToken();
            expect(authClient.getTokenInfo()).not.toBeNull();
            
            authClient.clearAuthentication();
            
            expect(authClient.getTokenInfo()).toBeNull();
            expect(await authClient.getAccessToken(false)).toBeNull();
        });
        
        it('should correctly report authentication capabilities', () => {
            const clientWithCreds = new AuthenticationClient({ clientId, clientSecret });
            expect(clientWithCreds.canAuthenticate()).toBe(true);
            
            const clientWithoutCreds = new AuthenticationClient({});
            expect(clientWithoutCreds.canAuthenticate()).toBe(false);
        });
        
        it('should handle concurrent token refresh attempts', async () => {
            // Set a token that expires in 1 second
            authClient.setAccessToken('expired', 1);
            
            // Wait for token to expire
            await new Promise(resolve => setTimeout(resolve, 1100));
            
            // Trigger multiple concurrent refreshes
            const promises = [
                authClient.getAccessToken(true),
                authClient.getAccessToken(true),
                authClient.getAccessToken(true)
            ];
            
            const tokens = await Promise.all(promises);
            
            // All should return the same token
            expect(tokens[0]).toBe(tokens[1]);
            expect(tokens[1]).toBe(tokens[2]);
            expect(tokens[0]).toBeTruthy();
        });
    });

    describe('getAuthCallback()', () => {
        it('should provide working auth callback for Viewer', async () => {
            await authClient.fetchAccessToken();
            
            const authCallback = authClient.getAuthCallback();
            
            // Test the callback
            const result = await new Promise<{ token: string | null; expiryTime: number }>((resolve) => {
                authCallback((token, expiryTime) => {
                    resolve({ token, expiryTime });
                });
            });
            
            expect(result.token).toBeTruthy();
            expect(result.expiryTime).toBeGreaterThan(0);
        });
        
        it('should handle errors in auth callback gracefully', async () => {
            const authCallback = authClient.getAuthCallback();
            
            const result = await new Promise<{ token: string | null; expiryTime: number }>((resolve) => {
                authCallback((token, expiryTime) => {
                    resolve({ token, expiryTime });
                });
            });
            
            expect(result.token).toBeNull();
            expect(result.expiryTime).toBe(0);
        });
    });
});