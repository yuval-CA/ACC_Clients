/**
 * Input validation utilities for APS/ACC API Client
 * Provides comprehensive validation for API parameters
 * @module core/validators
 */

import { ValidationError } from './errors.js';

/**
 * Validation rule interface
 */
export interface ValidationRule {
    type?: 'string' | 'number' | 'boolean' | 'array' | 'object' | 'function' | 'date' | 'regexp' | 'email' | 'url' | 'uuid' | 'urn';
    required?: boolean;
    min?: number;
    max?: number;
    pattern?: RegExp;
    enum?: unknown[];
    custom?: (value: unknown, obj?: unknown) => boolean;
    message?: string;
}

/**
 * Validation schema type
 */
export type ValidationSchema = Record<string, ValidationRule | ValidationRule[]>;

/**
 * Sanitization options interface
 */
export interface SanitizationOptions {
    trim?: boolean;
    stripHtml?: boolean;
    escape?: boolean;
    maxLength?: number;
}

/**
 * Validator class for input validation
 */
export class Validator {
    /**
     * Validates value against rules
     */
    public static validate<T = unknown>(
        value: unknown,
        rules: ValidationRule | ValidationRule[],
        fieldName: string = 'value'
    ): T {
        const ruleArray = Array.isArray(rules) ? rules : [rules];
        
        for (const rule of ruleArray) {
            this._validateRule(value, rule, fieldName);
        }
        
        return value as T;
    }

    /**
     * Validates single rule
     */
    private static _validateRule(value: unknown, rule: ValidationRule, fieldName: string): void {
        // Check required
        if (rule.required && (value === undefined || value === null || value === '')) {
            throw new ValidationError(
                rule.message || `${fieldName} is required`,
                fieldName
            );
        }

        // Skip other validations if value is not required and is null/undefined
        if (!rule.required && (value === undefined || value === null)) {
            return;
        }

        // Type validation
        if (rule.type && !this._validateType(value, rule.type)) {
            throw new ValidationError(
                rule.message || `${fieldName} must be of type ${rule.type}`,
                fieldName,
                { expectedType: rule.type, actualType: typeof value }
            );
        }

        // Min/Max validation
        if (rule.min !== undefined) {
            const size = this._getSize(value);
            if (size < rule.min) {
                throw new ValidationError(
                    rule.message || `${fieldName} must be at least ${rule.min}`,
                    fieldName,
                    { min: rule.min, actual: size }
                );
            }
        }

        if (rule.max !== undefined) {
            const size = this._getSize(value);
            if (size > rule.max) {
                throw new ValidationError(
                    rule.message || `${fieldName} must be at most ${rule.max}`,
                    fieldName,
                    { max: rule.max, actual: size }
                );
            }
        }

        // Pattern validation
        if (rule.pattern && typeof value === 'string') {
            if (!rule.pattern.test(value)) {
                throw new ValidationError(
                    rule.message || `${fieldName} does not match required pattern`,
                    fieldName,
                    { pattern: rule.pattern.toString() }
                );
            }
        }

        // Enum validation
        if (rule.enum && !rule.enum.includes(value)) {
            throw new ValidationError(
                rule.message || `${fieldName} must be one of: ${rule.enum.join(', ')}`,
                fieldName,
                { allowedValues: rule.enum, actualValue: value }
            );
        }

        // Custom validation
        if (rule.custom && !rule.custom(value)) {
            throw new ValidationError(
                rule.message || `${fieldName} failed custom validation`,
                fieldName
            );
        }
    }

    /**
     * Validates type
     */
    private static _validateType(value: unknown, type: ValidationRule['type']): boolean {
        switch (type) {
            case 'string':
                return typeof value === 'string';
            case 'number':
                return typeof value === 'number' && !isNaN(value);
            case 'boolean':
                return typeof value === 'boolean';
            case 'array':
                return Array.isArray(value);
            case 'object':
                return value !== null && typeof value === 'object' && !Array.isArray(value);
            case 'function':
                return typeof value === 'function';
            case 'date':
                return value instanceof Date || !isNaN(Date.parse(String(value)));
            case 'regexp':
                return value instanceof RegExp;
            case 'email':
                return this.isEmail(String(value));
            case 'url':
                return this.isURL(String(value));
            case 'uuid':
                return this.isUUID(String(value));
            case 'urn':
                return this.isURN(String(value));
            default:
                return true;
        }
    }

    /**
     * Gets size of value
     */
    private static _getSize(value: unknown): number {
        if (typeof value === 'string') return value.length;
        if (typeof value === 'number') return value;
        if (Array.isArray(value)) return value.length;
        if (value && typeof value === 'object') return Object.keys(value).length;
        return 0;
    }

    /**
     * Validates object against schema
     */
    public static validateObject<T = unknown>(obj: unknown, schema: ValidationSchema): T {
        const errors: ValidationError[] = [];
        const validated: Record<string, unknown> = {};
        const objRecord = obj as Record<string, unknown>;

        for (const [field, rules] of Object.entries(schema)) {
            try {
                validated[field] = this.validate(objRecord[field], rules, field);
            } catch (error) {
                if (error instanceof ValidationError) {
                    errors.push(error);
                } else {
                    throw error;
                }
            }
        }

        if (errors.length > 0) {
            throw new ValidationError(
                `Validation failed: ${errors.map(e => e.message).join('; ')}`,
                null,
                { errors }
            );
        }

        return validated as T;
    }

    /**
     * Checks if value is a valid email
     */
    public static isEmail(value: string): boolean {
        if (typeof value !== 'string') return false;
        const pattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        return pattern.test(value);
    }

    /**
     * Checks if value is a valid URL
     */
    public static isURL(value: string): boolean {
        if (typeof value !== 'string') return false;
        try {
            new URL(value);
            return true;
        } catch {
            return false;
        }
    }

    /**
     * Checks if value is a valid UUID
     */
    public static isUUID(value: string): boolean {
        if (typeof value !== 'string') return false;
        const pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        return pattern.test(value);
    }

    /**
     * Checks if value is a valid URN
     */
    public static isURN(value: string): boolean {
        if (typeof value !== 'string') return false;
        return value.startsWith('urn:');
    }

    /**
     * Checks if value is a valid Autodesk resource ID
     */
    public static isResourceId(value: string): boolean {
        if (typeof value !== 'string') return false;
        const pattern = /^[abcdw]\.[a-zA-Z0-9-_]+$/;
        return pattern.test(value);
    }

    /**
     * Sanitizes string input
     */
    public static sanitizeString(value: string, options: SanitizationOptions = {}): string {
        if (typeof value !== 'string') return '';
        
        let sanitized = value;
        
        // Trim whitespace
        if (options.trim !== false) {
            sanitized = sanitized.trim();
        }
        
        // Remove HTML tags
        if (options.stripHtml) {
            sanitized = sanitized.replace(/<[^>]*>/g, '');
        }
        
        // Escape special characters
        if (options.escape) {
            sanitized = sanitized
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#x27;');
        }
        
        // Max length
        if (options.maxLength && sanitized.length > options.maxLength) {
            sanitized = sanitized.substring(0, options.maxLength);
        }
        
        return sanitized;
    }

    /**
     * Coerces value to specified type
     */
    public static coerce<T = unknown>(value: unknown, type: string): T {
        if (value === null || value === undefined) return value as T;
        
        switch (type) {
            case 'string':
                return String(value) as T;
            case 'number':
                const num = Number(value);
                if (isNaN(num)) {
                    throw new ValidationError(`Cannot coerce ${value} to number`);
                }
                return num as T;
            case 'boolean':
                if (typeof value === 'string') {
                    return (value.toLowerCase() === 'true') as T;
                }
                return Boolean(value) as T;
            case 'date':
                const date = new Date(String(value));
                if (isNaN(date.getTime())) {
                    throw new ValidationError(`Cannot coerce ${value} to date`);
                }
                return date as T;
            case 'array':
                return (Array.isArray(value) ? value : [value]) as T;
            default:
                return value as T;
        }
    }
}

/**
 * Common validation schemas for APS/ACC API
 */
export const CommonSchemas = {
    /**
     * URN validation schema
     */
    urn: {
        type: 'string' as const,
        required: true,
        pattern: /^urn:/,
        message: 'Invalid URN format'
    },

    /**
     * Project ID validation schema
     */
    projectId: {
        type: 'string' as const,
        required: true,
        pattern: /^[a-zA-Z0-9-]+$/,
        message: 'Invalid project ID format'
    },

    /**
     * Hub ID validation schema
     */
    hubId: {
        type: 'string' as const,
        required: true,
        pattern: /^b\.[a-zA-Z0-9-]+$/,
        message: 'Invalid hub ID format'
    },

    /**
     * Database ID validation schema
     */
    dbId: {
        type: 'number' as const,
        required: true,
        min: 1,
        message: 'Invalid database ID'
    },

    /**
     * Pagination options schema
     */
    pagination: {
        limit: {
            type: 'number' as const,
            min: 1,
            max: 200,
            required: false
        },
        offset: {
            type: 'number' as const,
            min: 0,
            required: false
        }
    },

    /**
     * Date range schema
     */
    dateRange: {
        startDate: {
            type: 'date' as const,
            required: false
        },
        endDate: {
            type: 'date' as const,
            required: false,
            custom: (value: unknown, obj: unknown): boolean => {
                const objRecord = obj as Record<string, unknown>;
                return !objRecord.startDate || new Date(String(value)) >= new Date(String(objRecord.startDate));
            },
            message: 'End date must be after start date'
        }
    }
};

/**
 * Creates a validator function for repeated use
 */
export function createValidator<T = unknown>(schema: ValidationSchema): (data: unknown) => T {
    return (data: unknown): T => Validator.validateObject<T>(data, schema);
}

/**
 * Method decorator for validating parameters
 */
export function validateParams(schema: ValidationSchema) {
    return function (
        target: unknown,
        propertyKey: string,
        descriptor: PropertyDescriptor
    ): PropertyDescriptor {
        const originalMethod = descriptor.value;
        
        descriptor.value = async function(...args: unknown[]): Promise<unknown> {
            // Validate first argument as parameters object
            if (args[0]) {
                args[0] = Validator.validateObject(args[0], schema);
            }
            
            return originalMethod.apply(this, args);
        };
        
        return descriptor;
    };
}

/**
 * Method decorator for validating return value
 */
export function validateReturn(rules: ValidationRule) {
    return function (
        target: unknown,
        propertyKey: string,
        descriptor: PropertyDescriptor
    ): PropertyDescriptor {
        const originalMethod = descriptor.value;
        
        descriptor.value = async function(...args: unknown[]): Promise<unknown> {
            const result = await originalMethod.apply(this, args);
            return Validator.validate(result, rules, `${propertyKey} return value`);
        };
        
        return descriptor;
    };
}

/**
 * Validation decorators namespace
 */
export const Decorators = {
    validateParams,
    validateReturn
};

// Default export
export default {
    Validator,
    CommonSchemas,
    createValidator,
    Decorators
};