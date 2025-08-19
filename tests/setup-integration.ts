import { config } from 'dotenv';
import { join } from 'path';
import { existsSync } from 'fs';

// Load environment variables
const envPath = join(process.cwd(), '.env');
if (existsSync(envPath)) {
    config({ path: envPath });
    console.log('✓ Loaded .env file for integration tests');
} else {
    console.warn('⚠ No .env file found. Using environment variables.');
}

// Validate required environment variables
const requiredVars = ['APS_CLIENT_ID', 'APS_CLIENT_SECRET'];
const missingVars = requiredVars.filter(varName => !process.env[varName]);

if (missingVars.length > 0) {
    console.error('❌ Missing required environment variables:', missingVars.join(', '));
    console.error('Please create a .env file based on .env.example and provide valid credentials');
    process.exit(1);
}

// Set test environment
process.env.NODE_ENV = 'test';
process.env.APS_LOG_LEVEL = process.env.APS_LOG_LEVEL || 'error';

console.log('✓ Integration test environment configured');
console.log(`  - Environment: ${process.env.NODE_ENV}`);
console.log(`  - Log Level: ${process.env.APS_LOG_LEVEL}`);
console.log(`  - API Base URL: ${process.env.APS_BASE_URL || 'https://developer.api.autodesk.com'}`);