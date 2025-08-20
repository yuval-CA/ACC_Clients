/**
 * Authentication Client for Autodesk Platform Services
 * Enhanced with validation, logging, and error handling
 * @module clients/auth-client
 */

import { HTTPClient } from '../core/http-client.js';
import { AuthenticationError, ValidationError } from '../core/errors.js';
import { createLogger } from '../core/logger.js';
import { config } from '../core/config.js';
import { Validator } from '../core/validators.js';

/**
 * Token information interface
 */
export interface TokenInfo {
    access_token: string;
    token_type: string;
    expires_in: number;
    expires_at: number;
    refresh_token?: string;
}

/**
 * Authentication client options interface
 */
export interface AuthenticationClientOptions {
    clientId?: string;
    clientSecret?: string;
    scope?: string;
    onTokenRefresh?: (tokenInfo: TokenInfo) => void;
}

/**
 * Token callback function type
 */
export type TokenCallback = (token: string | null, expiryTime: number) => void;

/**
 * Auth callback function type
 */
export type AuthCallback = (callback: TokenCallback) => Promise<void>;

/**
 * Authentication client for managing OAuth tokens
 */
export class AuthenticationClient {
    private clientId: string | undefined;
    private clientSecret: string | undefined;
    private scope: string;
    private onTokenRefresh?: (tokenInfo: TokenInfo) => void;
    private tokenInfo: TokenInfo | null = null;
    private refreshPromise: Promise<TokenInfo> | null = null;
    private readonly logger: ReturnType<typeof createLogger>;
    private readonly httpClient: HTTPClient;

    /**
     * Creates an AuthenticationClient instance
     */
    constructor(options: AuthenticationClientOptions = {}) {
        this.clientId = options.clientId || config.get('auth.clientId');
        this.clientSecret = options.clientSecret || config.get('auth.clientSecret');
        this.scope = options.scope || config.get('auth.scope');
        this.onTokenRefresh = options.onTokenRefresh;
        
        this.logger = createLogger('AuthClient');
        this.httpClient = new HTTPClient({
            baseURL: config.get('endpoints.auth'),
            defaultHeaders: {
                'Content-Type': 'application/x-www-form-urlencoded'
            }
        });
    }

    /**
     * Sets access token directly
     */
    public setAccessToken(
        token: string, 
        expiresIn: number = 3600, 
        refreshToken: string | null = null
    ): AuthenticationClient {
        // Validate inputs
        Validator.validate(token, {
            type: 'string',
            required: true,
            min: 1
        }, 'token');
        
        Validator.validate(expiresIn, {
            type: 'number',
            min: 1
        }, 'expiresIn');

        this.tokenInfo = {
            access_token: token,
            token_type: 'Bearer',
            expires_in: expiresIn,
            expires_at: Date.now() + (expiresIn * 1000),
            refresh_token: refreshToken ?? undefined
        };

        this.logger.info('Access token set', {
            expiresIn,
            hasRefreshToken: !!refreshToken
        });

        return this;
    }

    /**
     * Gets current access token
     */
    public async getAccessToken(autoRefresh: boolean = true): Promise<string | null> {
        if (!this.tokenInfo) {
            this.logger.warn('No token available');
            return null;
        }

        // Check if token is expired or about to expire
        if (this.isTokenExpired() || this.isTokenExpiringSoon()) {
            if (autoRefresh && (this.canRefresh() || this.canAuthenticate())) {
                this.logger.info('Token expired or expiring soon, refreshing...');
                await this.refreshAccessToken();
            } else {
                this.logger.warn('Token expired and cannot refresh');
                return null;
            }
        }

        return this.tokenInfo.access_token;
    }

    /**
     * Checks if token is expired
     */
    public isTokenExpired(): boolean {
        if (!this.tokenInfo) return true;
        return Date.now() >= this.tokenInfo.expires_at;
    }

    /**
     * Checks if token is expiring soon
     */
    public isTokenExpiringSoon(bufferSeconds?: number): boolean {
        if (!this.tokenInfo) return true;
        
        const buffer = (bufferSeconds ?? config.get('auth.refreshBuffer', 300)) * 1000;
        return Date.now() >= (this.tokenInfo.expires_at - buffer);
    }

    /**
     * Gets token expiry time in seconds
     */
    public getTokenExpiryTime(): number {
        if (!this.tokenInfo) return 0;
        
        const remaining = Math.max(0, this.tokenInfo.expires_at - Date.now());
        return Math.floor(remaining / 1000);
    }

    /**
     * Gets authentication callback for Viewer initialization
     */
    public getAuthCallback(): AuthCallback {
        return async (callback: TokenCallback): Promise<void> => {
            try {
                const token = await this.getAccessToken();
                const expiryTime = this.getTokenExpiryTime();
                
                if (token) {
                    callback(token, expiryTime);
                } else {
                    callback(null, 0);
                }
            } catch (error) {
                this.logger.error('Auth callback error', { error: error as Error });
                callback(null, 0);
            }
        };
    }

    /**
     * Fetches new access token using client credentials
     * @throws {AuthenticationError} If authentication fails
     */
    public async fetchAccessToken(
        clientId?: string, 
        clientSecret?: string, 
        scope?: string
    ): Promise<TokenInfo> {
        const id = clientId ?? this.clientId;
        const secret = clientSecret ?? this.clientSecret;
        const authScope = scope ?? this.scope;

        // Validate credentials
        if (!id || !secret) {
            throw new ValidationError('Client ID and secret are required for authentication');
        }

        this.logger.info('Fetching new access token', { scope: authScope });

        try {
            const response = await this.httpClient.post('/token', 
                new URLSearchParams({
                    'client_id': id,
                    'client_secret': secret,
                    'grant_type': 'client_credentials',
                    'scope': authScope
                }).toString(),
                {
                    headers: {
                        'Content-Type': 'application/x-www-form-urlencoded'
                    },
                    retryAttempts: 1
                }
            );

            if (!response.isSuccess()) {
                throw new AuthenticationError(
                    `Authentication failed: ${response.statusText}`,
                    { status: response.status }
                );
            }

            const data = response.data as any;
            
            this.tokenInfo = {
                access_token: data.access_token,
                token_type: data.token_type || 'Bearer',
                expires_in: data.expires_in,
                expires_at: Date.now() + (data.expires_in * 1000),
                refresh_token: data.refresh_token
            };

            this.logger.info('Access token fetched successfully', {
                expiresIn: data.expires_in
            });

            // Call refresh callback if set
            if (this.onTokenRefresh) {
                this.onTokenRefresh(this.tokenInfo);
            }

            return this.tokenInfo;

        } catch (error) {
            this.logger.error('Failed to fetch access token', { error: error as Error });
            throw new AuthenticationError(
                'Failed to authenticate with Autodesk services',
                { originalError: error }
            );
        }
    }

    /**
     * Refreshes access token
     * @throws {AuthenticationError} If refresh fails
     */
    public async refreshAccessToken(): Promise<TokenInfo> {
        // Prevent multiple simultaneous refresh attempts
        if (this.refreshPromise) {
            this.logger.debug('Refresh already in progress, waiting...');
            return this.refreshPromise;
        }

        this.refreshPromise = this._performRefresh();
        
        try {
            const result = await this.refreshPromise;
            return result;
        } finally {
            this.refreshPromise = null;
        }
    }

    /**
     * Performs token refresh
     * @private
     */
    private async _performRefresh(): Promise<TokenInfo> {
        // Try refresh token if available
        if (this.tokenInfo?.refresh_token) {
            try {
                return await this._refreshWithRefreshToken();
            } catch (error) {
                this.logger.warn('Refresh token failed, trying client credentials', { error: error as Error });
            }
        }

        // Fall back to client credentials
        if (this.canAuthenticate()) {
            return await this.fetchAccessToken();
        }

        throw new AuthenticationError('Cannot refresh token: no refresh token or client credentials');
    }

    /**
     * Refreshes using refresh token
     * @private
     */
    private async _refreshWithRefreshToken(): Promise<TokenInfo> {
        if (!this.tokenInfo?.refresh_token) {
            throw new AuthenticationError('No refresh token available');
        }

        this.logger.info('Refreshing token using refresh token');

        const response = await this.httpClient.post('/token',
            new URLSearchParams({
                'grant_type': 'refresh_token',
                'refresh_token': this.tokenInfo.refresh_token,
                'client_id': this.clientId ?? '',
                'client_secret': this.clientSecret ?? ''
            }).toString(),
            {
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded'
                }
            }
        );

        if (!response.isSuccess()) {
            throw new AuthenticationError(
                `Token refresh failed: ${response.statusText}`,
                { status: response.status }
            );
        }

        const data = response.data as any;
        
        this.tokenInfo = {
            access_token: data.access_token,
            token_type: data.token_type || 'Bearer',
            expires_in: data.expires_in,
            expires_at: Date.now() + (data.expires_in * 1000),
            refresh_token: data.refresh_token || this.tokenInfo.refresh_token
        };

        this.logger.info('Token refreshed successfully');

        if (this.onTokenRefresh) {
            this.onTokenRefresh(this.tokenInfo);
        }

        return this.tokenInfo;
    }

    /**
     * Validates token by making test API call     
     * Validates a 2-legged token using the APS introspection endpoint.
     * @param token The access token to validate. If not provided, the currently stored token will be used.
     * @returns A promise that resolves to `true` if the token is active, otherwise `false`.
     */
    public async validateToken(token?: string): Promise<boolean> {
        const accessToken = token ?? this.tokenInfo?.access_token;

        if (!accessToken) {
            this.logger.warn('No token provided or stored for validation.');
            return false;
        }

        // For the introspection endpoint, authentication is done via a Basic Auth header
        // containing the URL-encoded client ID and client secret.
        if (!this.clientId || !this.clientSecret) {
            this.logger.warn('Cannot validate token: missing client credentials');
            return false;
        }

        const credentials = `${encodeURIComponent(this.clientId)}:${encodeURIComponent(this.clientSecret)}`;
        const base64Credentials = Buffer.from(credentials).toString('base64');

        try {
            const response = await this.httpClient.post<{ active: boolean }>(
                'https://developer.api.autodesk.com/authentication/v2/introspect',
                `token=${accessToken}`, // The token is sent in the form-encoded body
                {
                    headers: {
                        'Authorization': `Basic ${base64Credentials}`,
                        'Content-Type': 'application/x-www-form-urlencoded'
                    },
                    retryAttempts: 0,
                    throwOnError: true // Let the catch block handle API errors
                }
            );

            // A successful response will contain an "active" boolean property.
            const isValid = response.data?.active === true;
            
            this.logger.debug('Token validation result', { isValid });
            
            return isValid;

        } catch (error) {
            this.logger.error('Token validation failed due to an API error.', { error: error as Error });
            // If the introspection call fails (e.g., due to network issues or invalid credentials),
            // we can consider the token validation as failed.
            return false;
        }
    }

    /**
     * Clears stored authentication
     */
    public clearAuthentication(): void {
        this.tokenInfo = null;
        this.refreshPromise = null;
        this.logger.info('Authentication cleared');
    }

    /**
     * Gets authorization headers
     * @throws {AuthenticationError} If no valid token
     */
    public async getAuthHeaders(): Promise<Record<string, string>> {
        const token = await this.getAccessToken();
        
        if (!token) {
            throw new AuthenticationError('No valid access token available');
        }
        
        return {
            'Authorization': `Bearer ${token}`
        };
    }

    /**
     * Checks if can refresh token
     */
    public canRefresh(): boolean {
        return !!this.tokenInfo?.refresh_token;
    }

    /**
     * Checks if can authenticate with credentials
     */
    public canAuthenticate(): boolean {
        return !!(this.clientId && this.clientSecret);
    }

    /**
     * Gets token information
     */
    public getTokenInfo(): TokenInfo | null {
        return this.tokenInfo ? { ...this.tokenInfo } : null;
    }

    /**
     * Creates auth provider function for HTTP client
     */
    public createAuthProvider(): () => Promise<Record<string, string>> {
        return () => this.getAuthHeaders();
    }
}

// Create singleton instance
export const authClient = new AuthenticationClient();

// Export default
export default AuthenticationClient;