# Autodesk Platform Services API Clients

This folder contains TypeScript client modules for various Autodesk Platform Services (APS) and Autodesk Construction Cloud (ACC) APIs. Each client provides a high-level, type-safe interface with comprehensive error handling, validation, and logging capabilities.

## 📦 Available Clients

### 1. Authentication Client (`auth-client.ts`)
**Purpose:** Manages OAuth 2.0 authentication flows for Autodesk Platform Services.

**Key Features:**
- Three-legged OAuth flow for user authentication
- Two-legged OAuth flow for app-only authentication
- Automatic token refresh and caching
- User profile information retrieval
- Token introspection and validation

**Usage Example:**
```typescript
import { AuthClient } from './clients/auth-client';

const authClient = new AuthClient();

// Two-legged authentication (app-only)
const appToken = await authClient.authenticate2Legged(
  'your-client-id',
  'your-client-secret',
  ['data:read', 'data:write']
);

// Three-legged authentication (user)
const authUrl = authClient.generateAuthUrl(
  'your-client-id',
  'https://your-callback-url',
  ['data:read', 'user:read']
);

// Exchange code for token
const userToken = await authClient.getToken3Legged(
  'authorization-code',
  'your-client-id',
  'your-client-secret',
  'https://your-callback-url'
);
```

---

### 2. Data Management Client (`data-management-client.ts`)
**Purpose:** Manages file storage, project organization, and data operations in Autodesk Construction Cloud and BIM 360.

**Key Features:**
- Hub and project navigation
- Folder creation and management
- File upload with chunked transfer for large files
- File download with progress tracking
- Version management
- Item and folder search capabilities
- Automatic pagination support

**Usage Example:**
```typescript
import { DataManagementClient } from './clients/data-management-client';

const dmClient = new DataManagementClient(httpClient);

// Get all accessible hubs
const hubs = await dmClient.getHubs();

// Get projects within a hub
const projects = await dmClient.getProjects(hubId);

// Upload a file
const storage = await dmClient.createStorage(projectId, folderId, 'model.rvt');
await dmClient.uploadFile(storage.uploadUrl, fileContent, {
  onProgress: (progress) => console.log(`Upload: ${progress.progress}%`)
});

// Create first version or update existing
const item = await dmClient.createItem(projectId, folderId, storage.id, 'model.rvt');
```

---

### 3. Model Derivative Client (`model-derivative-client.ts`)
**Purpose:** Handles 3D model translation, processing, and derivative extraction for viewing and analysis.

**Key Features:**
- Model translation to various formats (SVF, SVF2, IFC, OBJ, etc.)
- Translation progress monitoring
- Metadata extraction
- Object tree and properties retrieval
- Thumbnail generation
- Manifest management
- Support for multiple output formats

**Usage Example:**
```typescript
import { ModelDerivativeClient } from './clients/model-derivative-client';

const mdClient = new ModelDerivativeClient(httpClient);

// Translate a model
const job = await mdClient.translateModel(urn, {
  format: OutputFormat.SVF2,
  views: ['2d', '3d'],
  onProgress: (progress) => console.log(`Translation: ${progress.progress}`)
});

// Wait for translation to complete
const manifest = await mdClient.waitForTranslation(urn, {
  maxWaitTime: 300000,
  onProgress: (progress) => console.log(`Status: ${progress.status}`)
});

// Get model metadata
const metadata = await mdClient.getMetadata(urn);
const properties = await mdClient.getProperties(urn, guid, [objectId]);
```

---

### 4. Viewer Client (`viewer-client.ts`)
**Purpose:** Manages Autodesk Viewer integration for 3D model visualization in web applications.

**Key Features:**
- Viewer initialization and configuration
- Model loading from URN
- Element selection and isolation
- Property queries (single and bulk)
- Camera control and navigation
- Theming and coloring
- Extension management
- Screenshot capture
- Search functionality
- Event handling system

**Usage Example:**
```typescript
import { ViewerClient } from './clients/viewer-client';

const viewerClient = new ViewerClient(httpClient);

// Initialize viewer environment
await viewerClient.initialize({
  getAccessToken: (callback) => callback(token, expiry)
});

// Create viewer instance
const viewer = viewerClient.createViewer('viewer-container', {
  extensions: ['Autodesk.DocumentBrowser'],
  theme: 'light'
});

// Load model
const model = await viewerClient.loadModel(urn, {
  onProgress: (event) => console.log('Loading...'),
  waitForGeometry: true
});

// Work with elements
const properties = await viewerClient.getProperties([dbId1, dbId2]);
viewerClient.isolate([dbId1, dbId2]);
viewerClient.fitToView([dbId1]);
```

---

### 5. BIM 360 Client (`bim360-client.ts`)
**Purpose:** Provides comprehensive access to BIM 360 and ACC construction management features.

**Key Features:**
- Issue management (create, read, update, delete)
- RFI (Request for Information) handling
- User and permission management
- Location/area management
- Issue type configuration
- Batch operations for bulk updates
- Automatic pagination
- Caching for frequently accessed data

**Usage Example:**
```typescript
import { BIM360Client } from './clients/bim360-client';

const bim360Client = new BIM360Client(httpClient);

// Create an issue
const issue = await bim360Client.createIssue(projectId, {
  title: 'Structural concern',
  description: 'Found crack in beam B-12',
  status: IssueStatus.OPEN,
  priority: IssuePriority.HIGH,
  assignedTo: 'user-id',
  location: { x: 100, y: 200, z: 50 }
});

// Get all issues with filters
const issues = await bim360Client.getAllIssues(projectId, {
  filterStatus: IssueStatus.OPEN,
  filterPriority: IssuePriority.HIGH,
  maxResults: 500
});

// Batch update multiple issues
const updates = [
  { issueId: 'issue1', updates: { status: IssueStatus.CLOSED } },
  { issueId: 'issue2', updates: { priority: IssuePriority.LOW } }
];
const results = await bim360Client.batchUpdateIssues(projectId, updates);
```

---

## 🚀 Getting Started

### Installation

All clients are written in TypeScript and require the following dependencies:

```bash
npm install axios winston joi
npm install --save-dev @types/node typescript
```

### Basic Setup

1. **Initialize HTTP Client:**
```typescript
import { HTTPClient } from '../core/http-client';
import { AuthProvider } from '../core/auth-provider';

const authProvider = new AuthProvider({
  clientId: process.env.APS_CLIENT_ID,
  clientSecret: process.env.APS_CLIENT_SECRET
});

const httpClient = new HTTPClient({
  baseURL: 'https://developer.api.autodesk.com',
  authProvider
});
```

2. **Create Client Instance:**
```typescript
import { DataManagementClient } from './clients/data-management-client';

const dmClient = new DataManagementClient(httpClient);
```

3. **Use with Error Handling:**
```typescript
try {
  const hubs = await dmClient.getHubs();
  console.log(`Found ${hubs.length} hubs`);
} catch (error) {
  if (error instanceof ValidationError) {
    console.error('Invalid input:', error.message);
  } else if (error instanceof NetworkError) {
    console.error('Network error:', error.message);
  } else {
    console.error('Unexpected error:', error);
  }
}
```

---

## 🏗️ Architecture

### Common Patterns

All clients follow these architectural patterns:

1. **Singleton Pattern**: Each client exports a singleton instance for convenient use
2. **Dependency Injection**: Accepts HTTPClient and Logger instances
3. **Strong Typing**: Full TypeScript support with comprehensive interfaces
4. **Error Handling**: Custom error types for different failure scenarios
5. **Logging**: Integrated logging with performance metrics
6. **Validation**: Input validation using schemas
7. **Caching**: Smart caching for frequently accessed data
8. **Retry Logic**: Automatic retry with exponential backoff

### Code Standards

All TypeScript clients adhere to:

- **ES Module Syntax**: Modern import/export statements
- **Async/Await**: Promise-based asynchronous operations
- **Interface Definitions**: Comprehensive type definitions for all data structures
- **JSDoc Comments**: Detailed documentation for all public methods
- **Enum Types**: Type-safe enumerations for constants
- **Error Boundaries**: Proper error handling and propagation
- **Performance Monitoring**: Built-in performance logging
- **Input Validation**: Schema-based validation for all inputs

---

## 📊 Client Comparison

| Client | Primary Use Case | Key Operations | Rate Limits |
|--------|-----------------|----------------|-------------|
| **auth-client** | Authentication | OAuth flows, token management | 100/min |
| **data-management-client** | File/Project management | Upload, download, versioning | 500/min |
| **model-derivative-client** | Model processing | Translation, metadata extraction | 200/min |
| **viewer-client** | 3D visualization | Model viewing, interaction | N/A (client-side) |
| **bim360-client** | Construction management | Issues, RFIs, collaboration | 300/min |

---

## 🔧 Configuration

All clients support configuration through environment variables or config objects:

```typescript
// Using environment variables
process.env.APS_CLIENT_ID = 'your-client-id';
process.env.APS_CLIENT_SECRET = 'your-client-secret';
process.env.APS_CALLBACK_URL = 'https://your-app.com/callback';

// Using config object
const config = {
  auth: {
    clientId: 'your-client-id',
    clientSecret: 'your-client-secret',
    scope: ['data:read', 'data:write']
  },
  dataManagement: {
    pageSize: 100,
    uploadChunkSize: 5242880 // 5MB
  },
  modelDerivative: {
    defaultFormat: 'svf2',
    translationTimeout: 300000
  }
};
```

---

## 🧪 Testing

Example test setup for clients:

```typescript
import { DataManagementClient } from './clients/data-management-client';
import { createMockHTTPClient } from '../test/mocks';

describe('DataManagementClient', () => {
  let client: DataManagementClient;
  let mockHttp: any;

  beforeEach(() => {
    mockHttp = createMockHTTPClient();
    client = new DataManagementClient(mockHttp);
  });

  test('should get hubs', async () => {
    mockHttp.get.mockResolvedValue({
      isSuccess: () => true,
      data: { data: [{ id: 'hub1', type: 'hubs' }] }
    });

    const hubs = await client.getHubs();
    expect(hubs).toHaveLength(1);
    expect(hubs[0].id).toBe('hub1');
  });
});
```

---

## 📝 Best Practices

1. **Always handle errors appropriately:**
   - Use try-catch blocks
   - Check for specific error types
   - Log errors for debugging

2. **Use progress callbacks for long operations:**
   - File uploads/downloads
   - Model translations
   - Batch operations

3. **Implement caching where appropriate:**
   - User information
   - Project metadata
   - Issue types and configurations

4. **Respect rate limits:**
   - Implement throttling for batch operations
   - Use exponential backoff for retries
   - Monitor API usage

5. **Clean up resources:**
   - Destroy viewer instances when done
   - Clear caches periodically
   - Cancel active operations if needed

---

## 🤝 Contributing

When adding new clients or modifying existing ones:

1. Maintain TypeScript typing throughout
2. Follow existing patterns and conventions
3. Include comprehensive JSDoc comments
4. Add unit tests for new functionality
5. Update this README with usage examples
6. Ensure all exports are properly typed

---

## 📄 License

These clients are part of the AutodeskApisTools project and follow the project's licensing terms.

---

## 🔗 Resources

- [Autodesk Platform Services Documentation](https://aps.autodesk.com)
- [Autodesk Viewer Documentation](https://aps.autodesk.com/en/docs/viewer/v7)
- [BIM 360 API Reference](https://aps.autodesk.com/en/docs/bim360/v1)
- [Data Management API Reference](https://aps.autodesk.com/en/docs/data/v2)
- [Model Derivative API Reference](https://aps.autodesk.com/en/docs/model-derivative/v2)