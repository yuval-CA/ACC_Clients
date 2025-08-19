/**
 * Main integration test suite runner
 * Imports and runs all client integration tests
 */

import { describe, beforeAll } from '@jest/globals';

// Import all test suites
import './auth-client.test.js';
import './data-management-client.test.js';
import './model-derivative-client.test.js';
import './bim360-client.test.js';
import './viewer-client.test.js';

describe('Autodesk Platform Services Integration Tests', () => {
    beforeAll(() => {
        console.log('');
        console.log('========================================');
        console.log('  Autodesk Platform Services');
        console.log('  Integration Test Suite');
        console.log('========================================');
        console.log('');
        console.log('Environment Configuration:');
        console.log(`  - Client ID: ${process.env.APS_CLIENT_ID ? '✓ Set' : '✗ Missing'}`);
        console.log(`  - Client Secret: ${process.env.APS_CLIENT_SECRET ? '✓ Set' : '✗ Missing'}`);
        console.log(`  - Environment: ${process.env.APS_ENVIRONMENT || 'production'}`);
        console.log(`  - Log Level: ${process.env.APS_LOG_LEVEL || 'error'}`);
        console.log('');
        console.log('Optional Test Resources:');
        console.log(`  - Model URN: ${process.env.APS_TEST_MODEL_URN ? '✓ Set' : '○ Not set'}`);
        console.log(`  - Translated URN: ${process.env.APS_TEST_MODEL_URN_TRANSLATED ? '✓ Set' : '○ Not set'}`);
        console.log(`  - BIM360 Project: ${process.env.APS_TEST_BIM360_PROJECT_ID ? '✓ Set' : '○ Not set'}`);
        console.log(`  - BIM360 Container: ${process.env.APS_TEST_BIM360_CONTAINER_ID ? '✓ Set' : '○ Not set'}`);
        console.log('');
        console.log('Note: Tests with missing optional resources will be skipped.');
        console.log('========================================');
        console.log('');
    });
});