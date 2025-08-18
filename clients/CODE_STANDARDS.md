# Code Standards for API Clients

This document outlines the coding standards and conventions used across all TypeScript client modules in this folder.

## TypeScript Standards

### 1. File Structure
```typescript
/**
 * Client description and purpose
 * @module clients/client-name
 */

// Imports (grouped and ordered)
import { HTTPClient } from '../core/http-client.js';
import { ValidationError, NotFoundError } from '../core/errors.js';
import { createLogger, PerformanceLogger } from '../core/logger.js';
import { config } from '../core/config.js';

// Enums
export enum Status {
    ACTIVE = 'active',
    INACTIVE = 'inactive'
}

// Interfaces (exported)
export interface ClientOptions {
    property: string;
    optionalProperty?: number;
}

// Private interfaces
interface InternalState {
    // ...
}

// Class definition
export class ClientName {
    // Private properties first
    private readonly logger: ReturnType<typeof createLogger>;
    private readonly httpClient: HTTPClient;
    
    // Constructor
    constructor(httpClient?: HTTPClient | null, logger?: ReturnType<typeof createLogger> | null) {
        // ...
    }
    
    // Public methods
    public async methodName(): Promise<ReturnType> {
        // ...
    }
    
    // Private methods
    private helperMethod(): void {
        // ...
    }
}

// Singleton export
export const clientInstance = new ClientName();

// Default export
export default ClientName;
```

### 2. Naming Conventions

#### Files
- Use kebab-case: `data-management-client.ts`
- Suffix with `-client` for client modules

#### Classes
- Use PascalCase: `DataManagementClient`
- Descriptive names indicating the service

#### Interfaces
- Use PascalCase: `IssueData`, `WebhookResponse`
- Suffix with descriptive type: `Options`, `Config`, `Result`, `Data`

#### Enums
- Use PascalCase: `IssueStatus`, `WebhookEvent`
- Enum values in UPPER_SNAKE_CASE: `OPEN`, `IN_PROGRESS`

#### Methods
- Use camelCase: `getHubs()`, `createIssue()`
- Async methods return Promises
- Boolean methods prefix with `is`, `has`, `can`

#### Variables
- Use camelCase: `projectId`, `maxRetries`
- Constants in UPPER_SNAKE_CASE: `DEFAULT_TIMEOUT`
- Private properties prefix with underscore optional

### 3. Type Definitions

#### Always use explicit types
```typescript
// Good
public async getProject(hubId: string, projectId: string): Promise<ProjectData> {
    // ...
}

// Bad
public async getProject(hubId, projectId) {
    // ...
}
```

#### Use interfaces over type aliases for objects
```typescript
// Good
export interface UserData {
    id: string;
    name: string;
    email: string;
}

// Avoid for objects
export type UserData = {
    id: string;
    name: string;
    email: string;
};
```

#### Use enums for fixed sets of values
```typescript
export enum Status {
    DRAFT = 'draft',
    PUBLISHED = 'published',
    ARCHIVED = 'archived'
}
```

### 4. Async/Await Pattern

#### Always use async/await over callbacks
```typescript
// Good
public async uploadFile(url: string, file: File): Promise<void> {
    try {
        const response = await this.httpClient.put(url, file);
        if (!response.isSuccess()) {
            throw new NetworkError('Upload failed');
        }
    } catch (error) {
        this.logger.error('Upload error', error);
        throw error;
    }
}

// Avoid
public uploadFile(url: string, file: File, callback: Function): void {
    // ...
}
```

### 5. Error Handling

#### Use custom error types
```typescript
import { ValidationError, NotFoundError, NetworkError } from '../core/errors.js';

// Throw specific errors
if (!isValid) {
    throw new ValidationError('Invalid input', 'fieldName');
}

if (response.status === 404) {
    throw new NotFoundError('Resource not found', 'resource', id);
}
```

#### Always log errors before throwing
```typescript
catch (error) {
    this.logger.error('Operation failed', { 
        operation: 'createIssue',
        projectId,
        error 
    });
    throw error;
}
```

### 6. Validation

#### Validate all public method inputs
```typescript
public async createFolder(projectId: string, parentId: string, name: string): Promise<FolderData> {
    // Validate inputs
    Validator.validate(projectId, CommonSchemas.projectId, 'projectId');
    Validator.validate(parentId, { type: 'string', required: true }, 'parentId');
    Validator.validate(name, { 
        type: 'string', 
        required: true,
        min: 1,
        max: 255
    }, 'name');
    
    // Method implementation
}
```

### 7. Logging

#### Use structured logging
```typescript
// Info level for important operations
this.logger.info('Creating issue', {
    projectId,
    title: issueData.title,
    priority: issueData.priority
});

// Debug level for detailed information
this.logger.debug('Cache hit', { 
    key: cacheKey,
    age: Date.now() - cached.time 
});

// Error level for failures
this.logger.error('Operation failed', {
    operation: 'uploadFile',
    fileSize,
    error: error.message
});
```

### 8. JSDoc Comments

#### Document all public methods
```typescript
/**
 * Creates a new issue in the project
 * @param projectId - The project identifier
 * @param issueData - Issue creation data
 * @returns The created issue
 * @throws {ValidationError} If input validation fails
 * @throws {NetworkError} If the API request fails
 */
public async createIssue(projectId: string, issueData: IssueData): Promise<IssueResult> {
    // ...
}
```

### 9. Performance

#### Use caching for frequently accessed data
```typescript
private readonly cache: Map<string, CacheEntry<any>>;
private readonly cacheTTL: number = 300000; // 5 minutes

public async getData(key: string): Promise<Data> {
    // Check cache first
    if (this.cache.has(key)) {
        const cached = this.cache.get(key)!;
        if (Date.now() - cached.time < this.cacheTTL) {
            return cached.data;
        }
    }
    
    // Fetch and cache
    const data = await this.fetchData(key);
    this.cache.set(key, { data, time: Date.now() });
    return data;
}
```

#### Measure performance for critical operations
```typescript
const result = await this.perfLogger.measure('operation-name', async () => {
    return await this.performOperation();
});
```

### 10. Module Exports

#### Use named exports with default
```typescript
// Named exports for types and instances
export enum Status { /* ... */ }
export interface Options { /* ... */ }
export class ClientName { /* ... */ }
export const clientInstance = new ClientName();

// Default export for the class
export default ClientName;
```

### 11. Dependencies

#### Import only what you need
```typescript
// Good - specific imports
import { ValidationError, NotFoundError } from '../core/errors.js';

// Avoid - namespace imports for local modules
import * as errors from '../core/errors.js';
```

### 12. Code Organization

#### Group related functionality
- Keep related interfaces together
- Group private methods at the bottom
- Organize methods by feature area

#### Method ordering
1. Constructor
2. Public methods (grouped by feature)
3. Private helper methods
4. Static methods

### 13. Testing Considerations

#### Make code testable
- Accept dependencies through constructor
- Use interfaces for dependencies
- Avoid static dependencies
- Return meaningful values for assertions

```typescript
constructor(
    httpClient?: HTTPClient | null,
    logger?: ReturnType<typeof createLogger> | null
) {
    this.httpClient = httpClient || new HTTPClient();
    this.logger = logger || createLogger('ClientName');
}
```

### 14. Configuration

#### Use configuration objects
```typescript
const DEFAULT_CONFIG = {
    pageSize: 100,
    timeout: 30000,
    retryAttempts: 3
};

public async operation(options: OperationOptions = {}): Promise<Result> {
    const config = { ...DEFAULT_CONFIG, ...options };
    // Use config
}
```

### 15. Null Safety

#### Use optional chaining and nullish coalescing
```typescript
// Optional chaining
const value = response.data?.attribute?.value;

// Nullish coalescing
const timeout = options.timeout ?? DEFAULT_TIMEOUT;

// Guard clauses
if (!this.viewer) {
    throw new ViewerError('Viewer not initialized');
}
```

## Code Review Checklist

Before committing client code, ensure:

- [ ] All methods have explicit return types
- [ ] All parameters have type annotations
- [ ] Public methods have JSDoc comments
- [ ] Errors are properly typed and logged
- [ ] Input validation is implemented
- [ ] Async operations use async/await
- [ ] No `any` types without justification
- [ ] Proper error handling with try-catch
- [ ] Consistent naming conventions
- [ ] No console.log statements (use logger)
- [ ] Exports are properly typed
- [ ] Dependencies are properly imported
- [ ] Code follows the module structure
- [ ] Performance considerations addressed
- [ ] Caching implemented where appropriate