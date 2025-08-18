# Core Modules for Autodesk Platform Services API Client

This folder contains the foundational TypeScript modules that power the Autodesk Platform Services (APS) and Autodesk Construction Cloud (ACC) API clients. These modules provide essential infrastructure for configuration management, error handling, HTTP communication, logging, and input validation.

## 📦 Module Overview

### 1. Configuration Module (`config.ts`)
**Purpose:** Centralized configuration management for all API clients and services.

**Key Features:**
- Environment-specific configurations (Production, Staging, Development, Test)
- Dynamic configuration loading from environment variables
- Configuration validation and type safety
- Nested configuration access with dot notation
- Configuration locking to prevent runtime modifications
- Deep merge capabilities for configuration overrides

**Usage Example:**
```typescript
import { config, Configuration, Environment } from './core/config.js';

// Access configuration values
const apiBase = config.get<string>('endpoints.base');
const timeout = config.get<number>('request.timeout', 30000);

// Create environment-specific configuration
const devConfig = Configuration.forEnvironment(Environment.DEVELOPMENT);

// Load from environment variables
config.loadFromEnv(process.env);

// Merge custom configuration
config.merge({
  auth: {
    clientId: 'your-client-id',
    clientSecret: 'your-client-secret'
  }
});

// Lock configuration in production
if (config.get('environment') === Environment.PRODUCTION) {
  config.lock();
}
```

**Configuration Structure:**
- **environment**: Current environment (production, staging, development, test)
- **endpoints**: API endpoint URLs for various services
- **auth**: Authentication settings (client ID, secret, scopes)
- **request**: HTTP request settings (timeout, retry, rate limiting)
- **viewer**: Autodesk Viewer configuration
- **cache**: Caching settings
- **logging**: Logging configuration
- **modelDerivative**: Model translation settings
- **dataManagement**: File management settings
- **bim360**: BIM 360 specific settings
- **features**: Feature flags for enabling/disabling capabilities

---

### 2. Error Handling Module (`errors.ts`)
**Purpose:** Structured error handling with custom error types for better debugging and error recovery.

**Key Features:**
- Hierarchical error classes extending from `APSError` base class
- Specific error types for different failure scenarios
- Error normalization for consistent handling
- Retryable error detection
- Rich error metadata and stack traces
- JSON serialization for logging and debugging

**Error Types:**
- **APSError**: Base error class for all API errors
- **AuthenticationError**: Authentication failures (401)
- **AuthorizationError**: Permission denied errors (403)
- **ValidationError**: Input validation failures (400)
- **NetworkError**: Network and HTTP errors
- **RateLimitError**: Rate limit exceeded (429)
- **TimeoutError**: Request timeout errors (408)
- **NotFoundError**: Resource not found (404)
- **TranslationError**: Model translation failures
- **ViewerError**: Viewer-specific errors
- **ConfigurationError**: Configuration issues

**Usage Example:**
```typescript
import { 
  ValidationError, 
  NetworkError, 
  normalizeError, 
  isRetryableError 
} from './core/errors.js';

// Throw specific errors
if (!isValidInput) {
  throw new ValidationError('Invalid project ID', 'projectId');
}

// Normalize unknown errors
try {
  await apiCall();
} catch (error) {
  const normalizedError = normalizeError(error);
  
  if (isRetryableError(normalizedError)) {
    // Retry the operation
    await retryOperation();
  } else {
    // Handle non-retryable error
    logger.error('Operation failed', normalizedError);
  }
}

// Access error metadata
catch (error) {
  if (error instanceof RateLimitError) {
    const retryAfter = error.retryAfter;
    await wait(retryAfter * 1000);
  }
}
```

---

### 3. HTTP Client Module (`http-client.ts`)
**Purpose:** Robust HTTP client with automatic retry, rate limiting, and comprehensive error handling.

**Key Features:**
- Automatic retry with exponential backoff
- Rate limiting to prevent API throttling
- Request/response interceptors for middleware
- Timeout handling with configurable limits
- Progress callbacks for file uploads/downloads
- Authentication provider integration
- Structured response objects with metadata
- Support for all HTTP methods
- Query parameter and header management
- FormData and JSON body support

**Usage Example:**
```typescript
import { HTTPClient, HttpMethod, createHTTPClient } from './core/http-client.js';

// Create client instance
const httpClient = createHTTPClient({
  baseURL: 'https://developer.api.autodesk.com',
  timeout: 30000,
  retryAttempts: 3,
  authProvider: async () => ({
    'Authorization': `Bearer ${await getToken()}`
  })
});

// Make requests
const response = await httpClient.get('/data/v1/projects', {
  params: { limit: 100, offset: 0 },
  headers: { 'X-User-Id': 'user123' }
});

// POST with body
const created = await httpClient.post('/data/v1/folders', {
  data: {
    attributes: {
      name: 'New Folder',
      type: 'folders'
    }
  }
});

// Upload with progress
await httpClient.put(uploadUrl, fileContent, {
  onProgress: (progress) => {
    console.log(`Upload progress: ${progress.percentage}%`);
  }
});

// Add interceptors
httpClient.addRequestInterceptor(async (config, metadata) => {
  console.log(`Request ${metadata.requestId}: ${config.method} ${config.url}`);
});

httpClient.addResponseInterceptor(async (response, metadata) => {
  console.log(`Response ${metadata.requestId}: ${response.status} in ${response.duration}ms`);
});
```

**Response Object:**
```typescript
interface HTTPResponse<T> {
  ok: boolean;              // True if status is 2xx
  status: number;           // HTTP status code
  statusText: string;       // Status message
  headers: Headers;         // Response headers
  url: string;             // Final URL after redirects
  data: T;                 // Parsed response body
  duration: number;        // Request duration in ms
  timestamp: string;       // ISO timestamp
  
  isSuccess(): boolean;    // Check if successful
  getHeader(name: string): string | null;  // Get header value
}
```

---

### 4. Logger Module (`logger.ts`)
**Purpose:** Comprehensive logging system with structured output and performance tracking.

**Key Features:**
- Multiple log levels (ERROR, WARN, INFO, DEBUG, TRACE)
- Contextual logging with module names
- Performance measurement utilities
- Log history with export capabilities
- Custom log handlers for integration
- Child loggers for component isolation
- API request/response logging helpers
- Method entry/exit tracking
- Configurable output formatting

**Log Levels:**
- **ERROR (0)**: Critical errors requiring immediate attention
- **WARN (1)**: Warning conditions that should be reviewed
- **INFO (2)**: Informational messages about system state
- **DEBUG (3)**: Detailed debugging information
- **TRACE (4)**: Very detailed trace information

**Usage Example:**
```typescript
import { createLogger, LogLevel, PerformanceLogger } from './core/logger.js';

// Create logger instance
const logger = createLogger('DataManager', {
  level: LogLevel.DEBUG,
  includeTimestamp: true,
  includeStackTrace: true
});

// Log messages at different levels
logger.error('Failed to upload file', new Error('Network timeout'));
logger.warn('Rate limit approaching', { remaining: 5 });
logger.info('File uploaded successfully', { fileId: 'file123', size: 1024 });
logger.debug('Processing request', { params: { id: 'abc' } });

// Create child logger
const uploadLogger = logger.child('Upload');
uploadLogger.info('Starting upload');

// Track performance
const perfLogger = new PerformanceLogger(logger);

// Measure async operations
const result = await perfLogger.measure('database-query', async () => {
  return await queryDatabase();
});

// Manual timing
perfLogger.start('processing');
await processData();
const duration = perfLogger.end('processing', { itemCount: 100 });

// API logging helpers
logger.apiRequest('POST', '/api/files', { body: 'file data' });
logger.apiResponse('POST', '/api/files', 201, 1250);
```

---

### 5. Validators Module (`validators.ts`)
**Purpose:** Input validation and sanitization utilities for API parameters.

**Key Features:**
- Type validation for all JavaScript primitives
- Pattern matching with regular expressions
- Range validation (min/max) for numbers and string lengths
- Enum validation for fixed value sets
- Custom validation functions
- Object schema validation
- Common validation schemas for APS/ACC APIs
- String sanitization utilities
- Type coercion helpers
- Validation decorators for methods

**Validation Rules:**
- **type**: Expected data type (string, number, boolean, array, object, date, email, url, uuid, urn)
- **required**: Whether the field is mandatory
- **min/max**: Minimum/maximum values or lengths
- **pattern**: Regular expression pattern to match
- **enum**: Array of allowed values
- **custom**: Custom validation function
- **message**: Custom error message

**Usage Example:**
```typescript
import { 
  Validator, 
  CommonSchemas, 
  createValidator,
  ValidationRule 
} from './core/validators.js';

// Simple validation
const email = Validator.validate<string>(
  userInput,
  { type: 'email', required: true },
  'email'
);

// Object schema validation
const schema = {
  projectId: CommonSchemas.projectId,
  name: {
    type: 'string' as const,
    required: true,
    min: 1,
    max: 255
  },
  tags: {
    type: 'array' as const,
    max: 10
  },
  priority: {
    type: 'number' as const,
    enum: [1, 2, 3, 4, 5]
  }
};

const validated = Validator.validateObject(input, schema);

// Create reusable validator
const validateProject = createValidator(schema);
const project = validateProject(userInput);

// String sanitization
const cleaned = Validator.sanitizeString(userInput, {
  trim: true,
  stripHtml: true,
  escape: true,
  maxLength: 100
});

// Type coercion
const number = Validator.coerce<number>('123', 'number');  // 123
const bool = Validator.coerce<boolean>('true', 'boolean'); // true
const date = Validator.coerce<Date>('2024-01-01', 'date'); // Date object

// Method decorators
class DataService {
  @validateParams({
    id: { type: 'string', required: true, pattern: /^[a-z0-9]+$/ }
  })
  async getItem(params: { id: string }) {
    // Method implementation
  }
  
  @validateReturn({ type: 'array', min: 0, max: 1000 })
  async listItems(): Promise<Item[]> {
    // Method implementation
  }
}
```

**Common Schemas:**
- **urn**: Autodesk URN format validation
- **projectId**: Project identifier validation
- **hubId**: Hub identifier validation (b.xxx format)
- **dbId**: Database ID validation (positive integer)
- **pagination**: Pagination parameters (limit, offset)
- **dateRange**: Date range validation with start/end dates

---

## 🚀 Getting Started

### Installation

Install required dependencies:

```bash
npm install axios winston joi
npm install --save-dev @types/node typescript
```

### TypeScript Configuration

Ensure your `tsconfig.json` includes:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "lib": ["ES2022"],
    "moduleResolution": "node",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true,
    "outDir": "./dist",
    "rootDir": "./",
    "types": ["node"]
  },
  "include": ["**/*.ts"],
  "exclude": ["node_modules", "dist"]
}
```

### Basic Setup Example

```typescript
import { config } from './core/config.js';
import { createHTTPClient } from './core/http-client.js';
import { createLogger } from './core/logger.js';
import { Validator } from './core/validators.js';

// Configure from environment
config.loadFromEnv(process.env);

// Create logger
const logger = createLogger('MyApp');

// Create HTTP client with auth
const httpClient = createHTTPClient({
  authProvider: async () => ({
    'Authorization': `Bearer ${await getAccessToken()}`
  })
});

// Validate input
const validatedInput = Validator.validateObject(userInput, {
  projectId: { type: 'string', required: true },
  fileName: { type: 'string', required: true, max: 255 }
});

// Make API call with error handling
try {
  const response = await httpClient.get('/projects/' + validatedInput.projectId);
  logger.info('Project retrieved', { projectId: validatedInput.projectId });
  return response.data;
} catch (error) {
  logger.error('Failed to get project', error);
  throw error;
}
```

---

## 📊 Module Dependencies

```
config.ts
├── errors.ts

errors.ts
(no internal dependencies)

http-client.ts
├── errors.ts
├── logger.ts
└── config.ts

logger.ts
(no internal dependencies)

validators.ts
└── errors.ts
```

---

## 🏗️ Architecture Principles

### Type Safety
- All modules use strict TypeScript typing
- No `any` types without explicit justification
- Comprehensive interface definitions
- Generic types for flexibility

### Error Handling
- Structured error hierarchy
- Rich error metadata
- Consistent error normalization
- Retryable error detection

### Performance
- Automatic retry with exponential backoff
- Rate limiting to prevent throttling
- Performance logging and metrics
- Efficient caching strategies

### Configurability
- Environment-specific configurations
- Runtime configuration updates
- Feature flags for capabilities
- Validation of configuration values

### Observability
- Structured logging with levels
- Performance measurement
- Request/response tracking
- Error tracking with stack traces

---

## 🧪 Testing

Example test setup:

```typescript
import { Configuration, Environment } from './core/config';
import { ValidationError } from './core/errors';
import { Validator } from './core/validators';

describe('Core Modules', () => {
  describe('Configuration', () => {
    test('should load environment-specific config', () => {
      const config = Configuration.forEnvironment(Environment.TEST);
      expect(config.get('environment')).toBe(Environment.TEST);
      expect(config.get('cache.enabled')).toBe(false);
    });
  });

  describe('Validation', () => {
    test('should validate email format', () => {
      expect(Validator.isEmail('user@example.com')).toBe(true);
      expect(Validator.isEmail('invalid')).toBe(false);
    });

    test('should throw on invalid input', () => {
      expect(() => {
        Validator.validate('', { required: true }, 'field');
      }).toThrow(ValidationError);
    });
  });
});
```

---

## 📝 Best Practices

1. **Always validate input** before making API calls
2. **Use structured logging** instead of console.log
3. **Handle errors appropriately** with try-catch blocks
4. **Configure retry logic** for network operations
5. **Use type-safe configuration** access
6. **Implement rate limiting** for API calls
7. **Track performance** of critical operations
8. **Sanitize user input** to prevent injection attacks
9. **Use environment-specific** configurations
10. **Lock configuration** in production environments

---

## 🔗 Required @types Packages

The following TypeScript type definition packages are required:

```json
{
  "devDependencies": {
    "@types/node": "^20.0.0",
    "typescript": "^5.0.0"
  }
}
```

Note: The modules are written in pure TypeScript and don't require additional @types packages for third-party libraries as they don't have external dependencies beyond Node.js built-ins.

---

## 📄 License

These core modules are part of the AutodeskApisTools project and follow the project's licensing terms.

---

## 🤝 Contributing

When modifying or extending these core modules:

1. Maintain strict TypeScript typing
2. Follow existing patterns and conventions
3. Add comprehensive JSDoc comments
4. Include unit tests for new functionality
5. Update this README with changes
6. Ensure backward compatibility
7. Run type checking before committing
