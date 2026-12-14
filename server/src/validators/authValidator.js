import { z } from 'zod';
import { parseOrThrow } from '../middleware/errorMiddleware.js';

const usernameRegex = /^[a-zA-Z0-9._-]{3,32}$/;

const setupSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      usernameRegex,
      'Username must be 3-32 characters (letters, numbers, dots, underscores, or hyphens).'
    )
    .optional(),
  name: z
    .string({ error: 'Name is required.' })
    .trim()
    .min(2, 'Name must be at least 2 characters long.')
    .max(80, 'Name cannot exceed 80 characters.'),
  email: z
    .string({ error: 'Email is required.' })
    .trim()
    .toLowerCase()
    .email('Please provide a valid email address.'),
  password: z
    .string({ error: 'Password is required.' })
    .min(8, 'Password must be at least 8 characters long.')
    .max(128, 'Password cannot exceed 128 characters.'),
});

const emailFormatSchema = z.string().email('Please provide a valid email address.');

const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().optional(),
    identifier: z.string().trim().toLowerCase().optional(),
    username: z.string().trim().toLowerCase().optional(),
    password: z
      .string({ error: 'Password is required.' })
      .min(1, 'Password is required.')
      .max(128, 'Password cannot exceed 128 characters.'),
  })
  .superRefine((data, ctx) => {
    const id = (data.identifier || data.email || data.username || '').trim();
    if (!id) {
      ctx.addIssue({
        code: 'custom',
        path: ['email'],
        message: 'Email or username is required.',
      });
      return;
    }

    if (id.includes('@')) {
      if (!emailFormatSchema.safeParse(id).success) {
        ctx.addIssue({
          code: 'custom',
          path: ['email'],
          message: 'Please provide a valid email address.',
        });
      }
    } else if (!usernameRegex.test(id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['email'],
        message: 'Please enter a valid email address or username.',
      });
    }
  })
  .transform((data) => ({
    identifier: (data.identifier || data.email || data.username).trim().toLowerCase(),
    password: data.password,
  }));

const forgotPasswordSchema = z.object({
  email: z
    .string({ error: 'Email is required.' })
    .trim()
    .toLowerCase()
    .email('Please provide a valid email address.'),
});

const resetPasswordSchema = z.object({
  email: z
    .string({ error: 'Email is required.' })
    .trim()
    .toLowerCase()
    .email('Please provide a valid email address.'),
  resetCode: z
    .string({ error: 'Reset code is required.' })
    .trim()
    .min(6, 'Reset code must be at least 6 characters.')
    .max(32, 'Reset code is invalid.')
    .transform((v) => v.toUpperCase()),
  newPassword: z
    .string({ error: 'New password is required.' })
    .min(8, 'New password must be at least 8 characters long.')
    .max(128, 'Password cannot exceed 128 characters.'),
});

const changePasswordSchema = z.object({
  email: z
    .string({ error: 'Email is required.' })
    .trim()
    .toLowerCase()
    .email('Please provide a valid email address.'),
  currentPassword: z
    .string({ error: 'Current password is required.' })
    .min(1, 'Current password is required.')
    .max(128, 'Password cannot exceed 128 characters.'),
  newPassword: z
    .string({ error: 'New password is required.' })
    .min(8, 'New password must be at least 8 characters long.')
    .max(128, 'Password cannot exceed 128 characters.'),
});

export function validateSetupPayload(payload) {
  return parseOrThrow(setupSchema, payload);
}

export function validateLoginPayload(payload) {
  return parseOrThrow(loginSchema, payload);
}

export function validateForgotPasswordPayload(payload) {
  return parseOrThrow(forgotPasswordSchema, payload);
}

export function validateResetPasswordPayload(payload) {
  return parseOrThrow(resetPasswordSchema, payload);
}

export function validateChangePasswordPayload(payload) {
  return parseOrThrow(changePasswordSchema, payload);
}
