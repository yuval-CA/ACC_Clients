# Autodesk Platform Services API Client Tests

This directory contains comprehensive test suites for the APS API client library.

## Test Structure

```
tests/
├── integration/           # Live API integration tests
│   ├── auth-client.test.ts
│   ├── data-management-client.test.ts
│   ├── model-derivative-client.test.ts
│   ├── bim360-client.test.ts
│   ├── viewer-client.test.ts
│   └── index.test.ts
├── unit/                  # Unit tests (to be added)
├── jest.integration.config.cjs
├── jest.unit.config.cjs
├── setup-integration.ts
├── setup-unit.ts
└── INTEGRATION_TEST_ENV_SETUP.md
```

## Quick Start

### 1. Set up environment

```bash
# Copy environment template
cp .env.example .env

# Edit .env and add your APS credentials
# See INTEGRATION_TEST_ENV_SETUP.md for details
```

### 2. Run tests

```bash
# Run all tests
npm test

# Run only integration tests
npm run test:integration

# Run only unit tests
npm run test:unit

# Run specific client tests
npm run test:integration:auth
npm run test:integration:data

# Run with coverage
npm run test:coverage

# Run in watch mode
npm run test:watch
```

## Integration Tests

Integration tests perform **live API calls** to Autodesk Platform Services to verify:

- ✅ Authentication and token management
- ✅ API request/response handling
- ✅ Error handling and retries
- ✅ Data validation and transformation
- ✅ End-to-end workflows

### Test Coverage by Client

| Client | Test Coverage | Key Features Tested |
|--------|--------------|-------------------|
| **AuthenticationClient** | 100% | Token fetch, refresh, validation, expiry management |
| **DataManagementClient** | 90% | Hubs, projects, folders, items, search, caching |
| **ModelDerivativeClient** | 85% | Translation, manifest, metadata, thumbnails, status tracking |
| **BIM360Client** | 80% | Issues CRUD, RFIs, batch operations, pagination |
| **ViewerClient** | 70% | Configuration, initialization, event management (non-browser) |

### Running Specific Tests

```bash
# Test authentication only
npm run test:integration -- --testNamePattern="AuthenticationClient"

# Test a specific feature
npm run test:integration -- --testNamePattern="token refresh"

# Run tests verbosely
npm run test:integration:verbose

# Debug tests
npm run test:integration:debug
```

## Environment Variables

### Required for all tests

- `APS_CLIENT_ID` - Your APS app client ID
- `APS_CLIENT_SECRET` - Your APS app client secret

### Optional for enhanced coverage

- `APS_TEST_MODEL_URN` - URN for translation tests
- `APS_TEST_MODEL_URN_TRANSLATED` - URN with completed translation
- `APS_TEST_BIM360_PROJECT_ID` - BIM360/ACC project ID
- `APS_TEST_BIM360_CONTAINER_ID` - Issues container ID

See [INTEGRATION_TEST_ENV_SETUP.md](./INTEGRATION_TEST_ENV_SETUP.md) for complete setup guide.

## Test Development Guidelines

### Writing Integration Tests

```typescript
describe('ClientName Integration Tests', () => {
    let client: ClientType;
    
    beforeAll(async () => {
        // Initialize authentication
        // Create client instance
    });
    
    afterAll(() => {
        // Clean up resources
    });
    
    describe('Feature', () => {
        it('should perform expected behavior', async () => {
            // Arrange
            const input = prepareTestData();
            
            // Act
            const result = await client.method(input);
            
            // Assert
            expect(result).toBeDefined();
            expect(result.property).toBe(expectedValue);
        });
        
        it('should handle errors gracefully', async () => {
            // Test error scenarios
            await expect(client.method(invalidInput))
                .rejects.toThrow(ExpectedError);
        });
    });
});
```

### Best Practices

1. **Clean up test data**: Always clean up created resources
2. **Handle missing resources**: Skip tests gracefully when optional resources aren't available
3. **Use descriptive names**: Test names should clearly describe what's being tested
4. **Test both success and failure**: Include error scenarios
5. **Avoid dependencies**: Tests should be independent and runnable in any order
6. **Log useful information**: Help developers understand test results

## Continuous Integration

These tests are designed to run in CI/CD pipelines:

```yaml
# Example GitHub Actions workflow
- name: Run Integration Tests
  env:
    APS_CLIENT_ID: ${{ secrets.APS_CLIENT_ID }}
    APS_CLIENT_SECRET: ${{ secrets.APS_CLIENT_SECRET }}
  run: npm run test:integration
```

## Troubleshooting

### Common Issues

1. **"Missing required environment variables"**
   - Ensure `.env` file exists with correct credentials

2. **"Authentication failed"**
   - Verify credentials are correct and app is active

3. **"No hubs/projects found"**
   - Ensure your app has proper permissions

4. **"Tests timing out"**
   - Check network connectivity
   - Increase timeout in jest config if needed

### Debug Mode

```bash
# Run with Node debugger
npm run test:integration:debug

# Run with verbose output
npm run test:integration:verbose

# Run single test file
npx jest tests/integration/auth-client.test.ts --verbose
```

## Contributing

When adding new tests:

1. Follow existing patterns and structure
2. Include both success and error cases
3. Document required environment variables
4. Update this README with coverage information
5. Ensure tests are idempotent and repeatable

## License

MIT