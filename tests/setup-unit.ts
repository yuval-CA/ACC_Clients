/**
 * Setup file for unit tests
 * Configures test environment and mocks
 */

// Set test environment
process.env.NODE_ENV = 'test';

// Suppress console output during unit tests if configured
if (process.env.SILENT_UNIT_TESTS === 'true') {
    global.console = {
        ...console,
        log: jest.fn(),
        debug: jest.fn(),
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
    };
}

// Mock external dependencies that shouldn't be called in unit tests
jest.mock('axios', () => ({
    default: {
        create: jest.fn(() => ({
            get: jest.fn(),
            post: jest.fn(),
            put: jest.fn(),
            patch: jest.fn(),
            delete: jest.fn(),
            interceptors: {
                request: { use: jest.fn() },
                response: { use: jest.fn() }
            }
        }))
    }
}));

// Set default test configuration
process.env.APS_LOG_LEVEL = 'error';
process.env.APS_ENVIRONMENT = 'test';

console.log('✓ Unit test environment configured');