# Integration Tests - Environment Setup Guide

This document describes all environment variables required to run the integration tests for the Autodesk Platform Services API clients.

## Required Environment Variables

These variables MUST be set for the integration tests to run:

```bash
# Autodesk Platform Services Credentials
APS_CLIENT_ID=your_client_id_here
APS_CLIENT_SECRET=your_client_secret_here
```

## Optional Test-Specific Variables

These variables enable additional test coverage. Without them, certain tests will be skipped:

### For Data Management Tests

```bash
# No additional variables required - tests will discover available hubs/projects
```

### For Model Derivative Tests

```bash
# URN of a model that hasn't been translated yet (for translation tests)
APS_TEST_MODEL_URN=dXJuOmFkc2sub2JqZWN0czpvcy5vYmplY3Q6eW91ci1idWNrZXQveW91ci1maWxlLnJ2dA

# URN of a model that has already been translated (for viewing tests)
APS_TEST_MODEL_URN_TRANSLATED=dXJuOmFkc2sub2JqZWN0czpvcy5vYmplY3Q6eW91ci1idWNrZXQvdHJhbnNsYXRlZC1maWxlLnJ2dA

# URN of a model that's safe to delete derivatives (optional)
APS_TEST_MODEL_URN_DELETABLE=dXJuOmFkc2sub2JqZWN0czpvcy5vYmplY3Q6eW91ci1idWNrZXQvZGVsZXRhYmxlLWZpbGUucnZ0
```

### For BIM360/ACC Tests

```bash
# BIM360/ACC Project ID (format: b.xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx)
APS_TEST_BIM360_PROJECT_ID=b.1234567890abcdef

# BIM360/ACC Issues Container ID 
APS_TEST_BIM360_CONTAINER_ID=b.1234567890abcdef

# An existing issue ID for read tests (optional)
APS_TEST_BIM360_ISSUE_ID=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
```

### For Viewer Tests

```bash
# Uses the same URN as Model Derivative tests
# APS_TEST_MODEL_URN_TRANSLATED is used for viewer initialization tests
```

## Additional Configuration Variables

These variables control test behavior but have sensible defaults:

```bash
# OAuth Scopes (default shown)
APS_AUTH_SCOPE=data:read data:write data:create bucket:create bucket:read

# API Base URL (default: production)
APS_BASE_URL=https://developer.api.autodesk.com

# Log level for tests (default: error)
APS_LOG_LEVEL=error

# Environment (default: production)
APS_ENVIRONMENT=production

# Request timeout in milliseconds (default: 30000)
APS_REQUEST_TIMEOUT=30000

# Maximum retry attempts (default: 3)
APS_RETRY_ATTEMPTS=3
```

## How to Set Up

1. **Copy the example file:**
   ```bash
   cp .env.example .env
   ```

2. **Get your APS credentials:**
   - Go to https://aps.autodesk.com
   - Create or select an app
   - Copy the Client ID and Client Secret

3. **Add your credentials to .env:**
   ```bash
   APS_CLIENT_ID=your_actual_client_id
   APS_CLIENT_SECRET=your_actual_client_secret
   ```

4. **Get test resource IDs (optional but recommended):**

   a. **For Model URNs:**
      - Upload a model to your APS storage
      - Get the URN from the upload response
      - Translate it using Model Derivative API
      - Use the URN for both `APS_TEST_MODEL_URN` and `APS_TEST_MODEL_URN_TRANSLATED`

   b. **For BIM360/ACC IDs:**
      - Access your BIM360/ACC account
      - Navigate to a project
      - Get the project ID from the URL or API
      - Get the issues container ID from the project settings

5. **Run the tests:**
   ```bash
   # Run all integration tests
   npm run test:integration

   # Run specific client tests
   npm run test:integration:auth
   npm run test:integration:data
   
   # Run with verbose output
   npm run test:integration:verbose
   ```

## Test Coverage by Environment Variables

| Test Suite | Required Variables | Optional Variables | Coverage without Optional |
|------------|-------------------|-------------------|---------------------------|
| AuthenticationClient | `APS_CLIENT_ID`, `APS_CLIENT_SECRET` | None | 100% |
| DataManagementClient | `APS_CLIENT_ID`, `APS_CLIENT_SECRET` | None | 100% (discovers available resources) |
| ModelDerivativeClient | `APS_CLIENT_ID`, `APS_CLIENT_SECRET` | `APS_TEST_MODEL_URN`, `APS_TEST_MODEL_URN_TRANSLATED` | ~40% (auth and error tests only) |
| BIM360Client | `APS_CLIENT_ID`, `APS_CLIENT_SECRET` | `APS_TEST_BIM360_PROJECT_ID`, `APS_TEST_BIM360_CONTAINER_ID` | ~20% (error tests only) |
| ViewerClient | `APS_CLIENT_ID`, `APS_CLIENT_SECRET` | `APS_TEST_MODEL_URN_TRANSLATED` | ~80% (non-browser tests) |

## Troubleshooting

### "Missing required environment variables"
- Ensure your `.env` file exists and contains the required credentials
- Check that the variable names match exactly (case-sensitive)

### "Authentication failed"
- Verify your Client ID and Client Secret are correct
- Check that your app has the required scopes enabled
- Ensure your app is active in the APS portal

### "No hubs found"
- Ensure your APS app has access to at least one hub
- Check that your account has proper permissions

### "Tests skipped"
- This is normal when optional environment variables are not set
- Add the optional variables to increase test coverage

## Security Notes

- **NEVER** commit the `.env` file to version control
- Keep your Client Secret secure
- Use different credentials for testing vs. production
- Rotate credentials regularly
- Consider using environment-specific apps in APS